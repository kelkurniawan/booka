import { after, NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { requestVisitorLocale } from "@/i18n/detect";
import { isVisitorLocale, type VisitorLocale } from "@/i18n/locales";
import { mapPublicBookingError } from "@/lib/booking/errors";
import { extractClientIp, hashClientIp, rateLimitAllows } from "@/lib/booking/rate-limit";
import { notifyBookingCreated } from "@/lib/notify/dispatch";
import { paymentHoldUntil } from "@/lib/booking/pay-request";
import { loadAvailableMethods, startBookingPayment } from "@/lib/payments/booking-payment";
import { findChargeProvider } from "@/lib/payments/charge-booking";
import { initialMethod, METHOD_INFO, type PaymentMethod } from "@/lib/payments/methods";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createBookingRequestSchema } from "@/lib/validations/booking";
import { localizeResponse } from "@/lib/visitor-errors";

/**
 * POST /api/bookings
 *
 * Titik masuk SATU-SATUNYA untuk membuat booking (docs/DECISIONS.md bagian
 * 1) -- `anon` tidak punya hak apa pun ke tabel `bookings`. Urutannya:
 *
 *   1. Validasi body dengan Zod.
 *   2. Resolve merchant lewat `username` (BUKAN `merchantId` dari klien --
 *      halaman publik mengirimnya tapi tidak rahasia, jadi tidak berbahaya
 *      dipakai untuk apa pun; kita tetap resolve sendiri lewat username
 *      supaya satu-satunya sumber kebenaran identitas merchant konsisten
 *      dengan GET /api/slots) lalu layanan (difilter aktif + milik
 *      merchant itu).
 *   3. Cek rate limit lewat RPC `check_booking_rate_limit` (3 percobaan per
 *      ip+merchant per 15 menit) -- IP pemanggil di-hash dulu, tidak pernah
 *      dikirim/dicatat mentah. Lihat src/lib/booking/rate-limit.ts dan
 *      supabase/migrations/20260813120000_harden_booking_abuse.sql.
 *   4. Cari provider penagih (koneksi ACTIVE), lalu panggil RPC `create_booking` (SECURITY DEFINER) -- transaksi
 *      insert-nya sendiri yang membaca ulang harga dari `services` dan
 *      menjaga slot bentrok/kuota, lihat migration-nya.
 *   5. Hanya bila status PENDING: tagih lewat startBookingPayment dengan metode
 *      utama merchant (atau satu-satunya metode). Tanpa metode pasti, pelanggan
 *      memilih di /pesanan. Booking dibatalkan hanya bila charge request ini
 *      gagal dan merchant cuma punya satu metode. CONFIRMED/REQUESTED tidak
 *      ditagih; hanya notifikasi dikirim.
 *
 * Kode voucher (opsional) diteruskan ke create_booking, yang menilai ulang
 * kelayakannya di dalam transaksi; charge tetap sebesar amount_due_now.
 *
 * Header `Idempotency-Key` (UUID, selain itu diabaikan) diteruskan ke
 * create_booking: percobaan ulang dengan kunci sama dalam 24 jam mendapat
 * booking pertama apa adanya, bukan booking kedua (audit F8). Replay tidak
 * pernah menagih dua kali: start_booking_payment memakai ulang kode PENDING
 * yang hidup atau menjawab BK111 selama charge pertama berjalan.
 */
export const POST = (request: NextRequest) => handleBooking(request);

type BookingDeps = {
  createClient: () => ReturnType<typeof createAdminClient>;
  findProvider: typeof findChargeProvider;
  schedule: (task: () => unknown) => void;
  ipHash: (headers: Headers) => string;
  startPayment: typeof startBookingPayment;
};
const realDeps: BookingDeps = {
  createClient: createAdminClient,
  findProvider: findChargeProvider,
  schedule: (task) => after(task),
  ipHash: (h) => hashClientIp(extractClientIp(h)),
  startPayment: startBookingPayment,
};

/** Galat bayar yang bukan kegagalan charge request ini: booking tidak boleh dibatalkan. */
const NOT_OWN_FAILURE = new Set(["BK111", "BK113", "BUSY"]);

/**
 * Isi POST; dependensi disuntikkan supaya pemetaan error dan argumen RPC bisa diuji. Pesan galat
 * mengikuti bahasa pengunjung (`locale` body, cookie, Accept-Language); `p_locale` hanya dari body.
 */
export async function handleBooking(request: Request, deps: BookingDeps = realDeps) {
  const raw = await readBody(request);
  const bodyLocale = (raw as { locale?: unknown } | null)?.locale;
  const response =
    raw instanceof NextResponse ? raw : await createBooking(request, raw, isVisitorLocale(bodyLocale) ? bodyLocale : null, deps);
  return localizeResponse(response, requestVisitorLocale(request, bodyLocale));
}

/** Isi JSON, atau respons 413/400 bila body terlalu besar atau rusak. */
async function readBody(request: Request): Promise<unknown> {
  // Batas ukuran body: payload sah di bawah 2 KB; Content-Length bisa dipalsukan
  // jadi panjang teks yang sudah terbaca diperiksa juga.
  const MAX_BODY_BYTES = 8 * 1024;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Body request terlalu besar" }, { status: 413 });
  }
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Body request terlalu besar" }, { status: 413 });
    }
    return JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Body request harus JSON valid" }, { status: 400 });
  }
}

async function createBooking(request: Request, rawBody: unknown, locale: VisitorLocale | null, deps: BookingDeps) {
  const parsed = createBookingRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data booking tidak valid", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { username, serviceId, staffId, startUtc, customer_name, customer_whatsapp, voucherCode } =
    parsed.data;
  const { partySize, areaId, tableId, customerNote, sessionId, attribution } = parsed.data;
  const { courtId, durationMinutes } = parsed.data;
  const idempotencyKey = z.uuid().safeParse(request.headers.get("idempotency-key")).data ?? null;

  // Service role -- anon tidak punya hak apa pun ke bookings/payment_connections.
  // Setiap query di bawah difilter merchant_id/username secara eksplisit
  // (AGENTS.md: createAdminClient() tidak punya jaring pengaman sendiri).
  const supabase = deps.createClient();

  const { data: merchant, error: merchantError } = await supabase
    .from("merchants")
    .select("id")
    .eq("username", username)
    .maybeSingle();

  if (merchantError) {
    console.error("[api/bookings] gagal memuat merchant", { username, error: merchantError });
    return NextResponse.json({ error: "Gagal memuat data merchant" }, { status: 500 });
  }
  if (!merchant) {
    return NextResponse.json({ error: "Merchant tidak ditemukan" }, { status: 404 });
  }

  // Bukan jaring pengaman utama -- create_booking() membaca ulang baris yang
  // sama di dalam transaksinya sendiri (errcode P0005 kalau tidak ada/tidak
  // aktif, dipetakan mapBookingError di bawah). Pengecekan di sini cuma
  // supaya request yang jelas salah sejak awal berhenti dengan 404 yang
  // jelas sebelum sempat memanggil payment gateway.
  const { data: service, error: serviceError } = await supabase
    .from("services")
    .select("id")
    .eq("id", serviceId)
    .eq("merchant_id", merchant.id)
    .eq("is_active", true)
    .maybeSingle();

  if (serviceError) {
    console.error("[api/bookings] gagal memuat layanan", { serviceId, error: serviceError });
    return NextResponse.json({ error: "Gagal memuat data layanan" }, { status: 500 });
  }
  if (!service) {
    return NextResponse.json(
      { error: "Layanan tidak ditemukan atau sudah tidak aktif" },
      { status: 404 },
    );
  }

  // Rate limit percobaan booking (3 per ip+merchant per 15 menit) -- lihat
  // check_booking_rate_limit di supabase/migrations/20260813120000_harden_
  // booking_abuse.sql. IP di-hash sebelum dikirim, TIDAK PERNAH mentah.
  //
  // Gagal MEMANGGIL rate limit (network/DB error) tidak memblokir booking --
  // mengikuti filosofi yang sama dengan p_ip_hash kosong di fungsi SQL-nya
  // ("membiarkan lewat lebih aman daripada memblokir semua orang"), cukup
  // dicatat di log supaya kalau ini sering terjadi tetap terlihat.
  const ipHash = deps.ipHash(request.headers);
  const rateLimit = await supabase.rpc("check_booking_rate_limit", {
    p_ip_hash: ipHash,
    p_merchant_id: merchant.id,
  });

  if (!rateLimitAllows(rateLimit, "allow", { route: "api/bookings", merchantId: merchant.id })) {
    return NextResponse.json(
      { error: "Terlalu banyak percobaan pemesanan. Coba lagi beberapa menit lagi." },
      { status: 429 },
    );
  }

  // Hanya memberi tahu create_booking apakah merchant bisa ditagih; mode
  // bayar efektif baru diketahui di dalam transaksinya, yang menolak (BK021)
  // booking yang harus dibayar online bila provider null.
  let provider;
  try {
    provider = await deps.findProvider(supabase, merchant.id);
  } catch (providerError) {
    console.error("[api/bookings] gagal memuat koneksi payment", {
      merchantId: merchant.id,
      error: providerError,
    });
    return NextResponse.json({ error: "Gagal memuat data pembayaran merchant" }, { status: 500 });
  }

  // Tautan iklan diurai di server, difilter merchant; tautan terarsip tetap mengatribusi.
  let adLinkId: string | null = null;
  if (attribution?.adLinkSlug) {
    const { data: adLink } = await supabase
      .from("ad_links")
      .select("id")
      .eq("merchant_id", merchant.id)
      .eq("slug", attribution.adLinkSlug)
      .maybeSingle();
    adLinkId = adLink?.id ?? null;
  }

  const { data: bookingRows, error: bookingError } = await supabase.rpc("create_booking", {
    p_merchant_id: merchant.id,
    p_service_id: serviceId,
    p_start_datetime: startUtc,
    p_customer_name: customer_name,
    p_customer_whatsapp: customer_whatsapp,
    p_staff_id: staffId,
    p_can_charge: provider !== null,
    p_voucher_code: voucherCode,
    p_party_size: partySize,
    p_area_id: areaId,
    p_table_id: tableId,
    p_customer_note: customerNote,
    p_session_id: sessionId,
    p_ad_link_id: adLinkId,
    p_utm_source: attribution?.utmSource ?? null,
    p_utm_medium: attribution?.utmMedium ?? null,
    p_utm_campaign: attribution?.utmCampaign ?? null,
    p_referrer_host: attribution?.referrerHost ?? null,
    // Sewa lapangan: layanan lain mengabaikan keduanya di dalam create_booking.
    p_court_id: courtId,
    p_duration_minutes: durationMinutes,
    p_idempotency_key: idempotencyKey,
    p_locale: locale,
  });

  if (bookingError) {
    // Teks error Postgres mentah TIDAK PERNAH diteruskan ke klien -- lihat
    // komentar mapBookingError di src/lib/booking/errors.ts.
    const { mapped, code } = mapPublicBookingError(bookingError.code);
    if (mapped.status >= 500) {
      console.error("[api/bookings] create_booking gagal", {
        merchantId: merchant.id,
        serviceId,
        error: bookingError,
      });
    }
    return NextResponse.json({ error: mapped.message, code }, { status: mapped.status });
  }

  const booking = bookingRows?.[0];
  if (!booking) {
    console.error("[api/bookings] create_booking tidak mengembalikan baris", {
      merchantId: merchant.id,
      serviceId,
    });
    return NextResponse.json({ error: "Gagal membuat booking, silakan coba lagi." }, { status: 500 });
  }

  const bookingUrl = ROUTES.bookingStatus(booking.access_token);

  if (booking.status !== "PENDING") {
    // CONFIRMED (bayar di tempat) atau REQUESTED: tidak ada charge.
    deps.schedule(() => notifyBookingCreated(booking.id));
    return NextResponse.json(
      { bookingId: booking.id, status: booking.status, bookingUrl, pixelEventId: booking.pixel_event_id, value: Number(booking.amount_due_now) + Number(booking.amount_due_on_site) },
      { status: 201 },
    );
  }

  const value = Number(booking.amount_due_now) + Number(booking.amount_due_on_site);
  const pendingBody = {
    bookingId: booking.id,
    status: booking.status,
    expires_at: booking.expires_at,
    // Token mentahnya TIDAK dikirim, hanya path yang menyematkannya.
    bookingUrl,
    pixelEventId: booking.pixel_event_id,
    value,
  };

  const cancelPending = async (reason: string) => {
    // Hanya PENDING tanpa kode bayar: booking yang sudah punya kode (mis.
    // replay) tidak pernah dibatalkan di sini (F10).
    const { error: cancelError } = await supabase
      .from("bookings")
      .update({ status: "CANCELLED", cancelled_at: new Date().toISOString(), cancel_reason: reason })
      .eq("id", booking.id)
      .eq("merchant_id", merchant.id)
      .eq("status", "PENDING")
      .is("payment_url", null);

    if (cancelError) {
      // Dua kegagalan beruntun (charge + rollback): dicatat, bukan dilempar,
      // supaya pelanggan tetap menerima respons yang jelas di bawah.
      console.error("[api/bookings] gagal membatalkan booking setelah charge gagal", {
        bookingId: booking.id,
        error: cancelError,
      });
    }
  };

  // PENDING hanya mungkin dengan provider (BK021 menolak sisanya), kecuali
  // harga 0 tanpa koneksi: tidak bisa ditagih, jangan biarkan menahan slot.
  if (!provider) {
    await cancelPending("Merchant belum mengaktifkan pembayaran");
    return NextResponse.json({ error: "Merchant belum mengaktifkan pembayaran" }, { status: 409 });
  }

  // numeric(12,2): Number() berjaga-jaga kalau postgrest-js mengembalikan string.
  const amount = Math.round(Number(booking.amount_due_now));
  let available: PaymentMethod[];
  let method: PaymentMethod | null;
  try {
    const loaded = await loadAvailableMethods(supabase, merchant.id, provider, amount);
    available = loaded.available;
    method = initialMethod({ available, defaultMethod: loaded.defaultMethod });
  } catch (loadError) {
    // Booking tetap PENDING; pelanggan memilih metode di /pesanan.
    console.error("[api/bookings] gagal memuat metode bayar", { merchantId: merchant.id, error: loadError });
    return NextResponse.json(pendingBody, { status: 201 });
  }
  // Tidak ada metode untuk nominal ini: booking yang tidak bisa dibayar tidak boleh mengunci slot.
  if (available.length === 0) {
    await cancelPending("Nominal pesanan di luar batas metode pembayaran");
    const { mapped } = mapPublicBookingError("BK110");
    return NextResponse.json({ error: mapped.message, code: "BK110" }, { status: mapped.status });
  }
  if (!method) return NextResponse.json(pendingBody, { status: 201 });

  const result = await deps.startPayment(supabase, {
    bookingId: booking.id,
    merchantId: merchant.id,
    method,
    provider,
    holdUntil: paymentHoldUntil(booking.expires_at, Date.now()),
    customerName: booking.customer_name,
    customerPhone: booking.customer_whatsapp,
    accessToken: booking.access_token,
    serviceName: booking.service_name,
  });

  if (result.ok) {
    const { payment } = result;
    return NextResponse.json(
      {
        ...pendingBody,
        expires_at: payment.expiresAt,
        // Klien lama membaca payment_url; hanya QRIS yang punya string QR di sini.
        ...(payment.display.kind === "qr" && { payment_url: payment.display.qrString }),
        payment,
      },
      { status: 201 },
    );
  }

  // Lebih dari satu metode: booking tetap PENDING, pelanggan memilih metode lain di /pesanan.
  if (available.length > 1) return NextResponse.json(pendingBody, { status: 201 });

  // BK109: metode itu baru ditandai tidak tersedia; bila metode lain (jaring
  // pengaman QRIS) kini bisa dipakai, pelanggan membayar di /pesanan.
  if (result.code === "BK109") {
    try {
      const reloaded = await loadAvailableMethods(supabase, merchant.id, provider, amount);
      if (reloaded.available.some((m) => m !== method)) return NextResponse.json(pendingBody, { status: 201 });
    } catch (reloadError) {
      console.error("[api/bookings] gagal memuat ulang metode bayar", { merchantId: merchant.id, error: reloadError });
    }
  }

  // Satu-satunya metode gagal ditagih oleh request ini: booking yang tidak bisa
  // dibayar tidak boleh menghabiskan kuota atau mengunci slot.
  if (!NOT_OWN_FAILURE.has(result.code)) await cancelPending(`Gagal membuat kode pembayaran ${METHOD_INFO[method].label}`);
  return NextResponse.json({ error: result.message, code: result.code }, { status: result.status });
}
