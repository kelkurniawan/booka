import { after, NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { notifyBookingPaid } from "@/lib/notify/dispatch";
import { handleOrderWebhook, parseOrderWebhook } from "@/lib/orders/webhook";
import { getAdapter } from "@/lib/payments";
import { loadMerchantCredential } from "@/lib/payments/credentials";
import { isSandboxBlocked, SANDBOX_BLOCKED_CODE } from "@/lib/payments/environment";
import { parseProviderParam } from "@/lib/payments/oauth-config";
import {
  PaymentUnverifiableError,
  verifyMidtransPayment,
  verifyXenditPayment,
} from "@/lib/payments/verify-payment";
import {
  extractProviderOrderId,
  mapProviderStatus,
  shouldMarkPaid,
} from "@/lib/payments/webhook-status";
import { createAdminClient } from "@/lib/supabase/admin";
import type { BookingStatus, PaymentProvider } from "@/types/database";

type BookingLookupRow = { id: string; merchant_id: string; status: BookingStatus; amount_due_now: number };

/**
 * Subset kecil dari `SupabaseClient<Database>` -- persis chain query yang
 * dipakai `handleWebhook` di bawah, tidak lebih. Ada supaya test bisa
 * menyuntik admin client palsu tanpa harus meniru seluruh tipe postgrest-js
 * (lihat route.test.ts). `defaultDeps` di bawah meng-cast klien admin
 * sungguhan ke tipe ini sekali di satu titik -- bukan berarti klien
 * sungguhan benar-benar terbatas segini, hanya bagian ini yang dipakai.
 */
type WebhookAdminClient = {
  from(table: "bookings"): {
    select(columns: string): {
      eq(
        column: string,
        value: string,
      ): {
        eq(
          column: string,
          value: string,
        ): { maybeSingle(): Promise<{ data: BookingLookupRow | null; error: unknown }> };
      };
    };
    update(values: Record<string, unknown>): {
      eq(
        column: string,
        value: string,
      ): {
        eq(
          column: string,
          value: string,
        ): { select(columns: "id"): Promise<{ data: { id: string }[] | null; error: unknown }> };
      };
    };
  };
};

/**
 * Dependensi yang bisa disuntik `handleWebhook` -- seam untuk test
 * (route.test.ts men-stub ketiganya langsung, tanpa jaringan/DB sungguhan).
 * `POST` di bawah selalu memanggil `handleWebhook` tanpa argumen ke-4, jadi
 * memakai `defaultDeps` (implementasi asli).
 */
export type WebhookDeps = {
  createAdminClient: () => WebhookAdminClient;
  loadMerchantCredential: typeof loadMerchantCredential;
  getAdapter: typeof getAdapter;
  /**
   * Memicu notifikasi "DP sudah dibayar". Implementasi asli menjadwalkannya
   * lewat `after()` supaya respons 200 ke gateway tidak menunggu email/WA
   * terkirim. Idempotensinya dijaga notification_log, jadi aman dipanggil
   * lebih dari sekali untuk booking yang sama.
   */
  onPaid: (bookingId: string) => void;
  /** Menulis kejadian PAID funnel (idempoten). Mengembalikan error bila gagal; tidak pernah melempar. */
  recordPaidEvent: (bookingId: string) => Promise<unknown>;
  /** fetch ke API status gateway (verifikasi ulang); test menyuntik jawaban palsu. */
  fetch: typeof fetch;
};

const defaultDeps: WebhookDeps = {
  createAdminClient: () => createAdminClient() as unknown as WebhookAdminClient,
  loadMerchantCredential,
  getAdapter,
  onPaid: (bookingId) => after(() => notifyBookingPaid(bookingId)),
  recordPaidEvent: async (bookingId) => {
    const { error } = await createAdminClient().rpc("record_paid_event", { p_booking_id: bookingId });
    return error;
  },
  fetch: (...args) => fetch(...args),
};

/**
 * Logika inti `POST /api/webhooks/[provider]`, dipisah dari handler Next.js
 * supaya bisa dites langsung (lihat route.test.ts) tanpa membangun
 * `NextRequest` sungguhan atau memukul Supabase asli. `POST` di bawah cuma
 * bertugas mem-parsing request Next.js jadi (provider, body, headers) lalu
 * memanggil ini.
 *
 * WAJIB balas HTTP 200 secepatnya begitu payload sudah diproses/diputuskan
 * -- gateway akan retry berkali-kali kalau tidak menerima 2xx dalam waktu
 * singkat. Tidak ada message queue di proyek ini (lihat docs/DECISIONS.md
 * dan komentar di bawah dekat notifikasi WhatsApp) jadi update status
 * dikerjakan langsung inline di sini -- bukan alasan untuk melakukan kerja
 * lain yang lambat (kirim WA, dst.) di jalur ini.
 */
export async function handleWebhook(
  provider: PaymentProvider,
  body: Record<string, unknown>,
  headers: Record<string, string>,
  deps: WebhookDeps = defaultDeps,
): Promise<NextResponse> {
  const orderId = extractProviderOrderId(provider, body);
  if (!orderId) {
    // Payload tidak punya order id yang bisa dikenali -- tidak ada booking
    // yang mungkin dicocokkan. Balas 200: payload semacam ini tidak akan
    // pernah valid, jadi retry gateway hanya buang-buang.
    console.warn("[webhooks] payload tanpa order id yang dikenali", { provider });
    return NextResponse.json({ ok: true });
  }

  const admin = deps.createAdminClient();
  const { data: booking, error: bookingError } = await admin
    .from("bookings")
    .select("id, merchant_id, status, amount_due_now")
    .eq("payment_reference", orderId)
    .eq("payment_provider", provider)
    .maybeSingle();

  if (bookingError) {
    console.error("[webhooks] gagal memuat booking", { provider, orderId, error: bookingError });
    return NextResponse.json({ error: "Gagal memuat booking" }, { status: 500 });
  }

  if (!booking) {
    // Webhook untuk order id yang tidak dikenal (mis. booking test dari
    // dashboard sandbox provider, atau data sudah dibersihkan) TIDAK BOLEH
    // membuat gateway retry selamanya -- balas 200, cukup dicatat di log.
    console.warn("[webhooks] booking tidak ditemukan untuk order id", { provider, orderId });
    return NextResponse.json({ ok: true });
  }

  // Signature diverifikasi dengan Server Key/token milik MERCHANT PEMILIK
  // booking ini (bukan kredensial global) -- setiap merchant punya
  // kredensial payment gateway sendiri.
  const credential = await deps.loadMerchantCredential(booking.merchant_id, provider);
  if (!credential) {
    // Koneksi merchant sudah tidak ACTIVE (dicabut/kedaluwarsa) -- signature
    // tidak bisa diverifikasi sama sekali. Diperlakukan sebagai tidak valid,
    // bukan error server.
    console.error("[webhooks] kredensial merchant tidak ditemukan/tidak aktif", {
      provider,
      merchantId: booking.merchant_id,
    });
    return NextResponse.json({ error: "Kredensial tidak ditemukan" }, { status: 401 });
  }

  // Batas keamanan utama endpoint ini -- webhook palsu (signature tidak
  // cocok) TIDAK BOLEH bisa mengubah status booking apa pun. Verifikasi
  // ini WAJIB terjadi sebelum baris UPDATE mana pun di bawah -- lihat
  // route.test.ts kasus (a): signature tidak valid harus 401 dan nol
  // panggilan UPDATE.
  const adapter = deps.getAdapter(provider);
  const validSignature = adapter.verifyWebhookSignature({
    body,
    headers,
    credential: credential.credential,
    webhookToken: credential.webhookToken,
  });

  if (!validSignature) {
    console.warn("[webhooks] signature tidak valid", { provider, bookingId: booking.id });
    return NextResponse.json({ error: "Signature tidak valid" }, { status: 401 });
  }

  // Koneksi uji di produksi live-only tidak pernah boleh menandai lunas:
  // tanpa verifikasi dan tanpa UPDATE, 200 supaya gateway berhenti mengulang.
  if (isSandboxBlocked(credential.environment)) {
    console.warn(`[webhooks] ${SANDBOX_BLOCKED_CODE} notifikasi dari koneksi sandbox diabaikan`, {
      provider,
      bookingId: booking.id,
    });
    return NextResponse.json({ ok: true });
  }

  // Idempotensi: lihat komentar shouldMarkPaid di webhook-status.ts. Booking
  // yang sudah PAID (event duplikat) atau CANCELLED (pembayaran telat)
  // tidak diproses lagi -- keduanya dibalas 200 supaya gateway berhenti
  // retry, tanpa efek samping apa pun (nol panggilan UPDATE -- route.test.ts
  // kasus (b)).
  if (!shouldMarkPaid(booking.status)) {
    // Event duplikat untuk booking yang sudah PAID memicu ulang notifikasi:
    // kalau pengiriman pertama sempat terputus (fungsi dihentikan sebelum
    // after() selesai), retry gateway menjadi kesempatan kedua. Yang sudah
    // terkirim tidak terkirim lagi -- notification_log yang menjaga.
    if (booking.status === "PAID") {
      deps.onPaid(booking.id);
      // Retry gateway juga kesempatan kedua mencatat PAID bila percobaan pertama gagal.
      await recordPaidSafely(deps, booking.id);
    }
    if (booking.status === "CANCELLED") {
      console.warn(
        "[webhooks] pembayaran diterima untuk booking yang sudah CANCELLED, tidak di-flip ke PAID",
        { provider, bookingId: booking.id },
      );
    }
    return NextResponse.json({ ok: true });
  }

  const outcome = mapProviderStatus(provider, body);
  if (outcome !== "PAID") {
    // Status seperti expire/cancel/deny/pending -- tidak melakukan apa pun,
    // cron pembatalan booking kedaluwarsa (Task 10) yang menangani expiry.
    return NextResponse.json({ ok: true });
  }

  // Isi notifikasi tidak dipercaya (M1, M2): Midtrans tidak menandatangani
  // transaction_status, Xendit tidak menandatangani apa pun. Status, jumlah,
  // dan referensi diambil ulang dari API gateway dengan kunci merchant.
  let verified;
  try {
    verified =
      provider === "MIDTRANS"
        ? await verifyMidtransPayment(orderId, credential.credential, deps.fetch, credential.environment)
        : await verifyXenditPayment({ kind: "qr", id: xenditQrId(body) }, credential.credential, deps.fetch);
    // Notifikasi lunas bisa tiba sebelum API status gateway ikut mencatatnya:
    // PENDING belum bukti tidak lunas, jadi diulang (503) alih-alih dibuang.
    if (verified.status === "PENDING") throw new PaymentUnverifiableError("API gateway masih mencatat PENDING");
  } catch (error) {
    // Gangguan sementara, status masih PENDING, atau payload tak terbaca (mis. tanpa qr_id): 503
    // supaya gateway mengirim ulang dan kegagalannya terlihat di dashboard.
    console.error("[webhooks] BK107 pembayaran tidak bisa diverifikasi ke gateway", {
      provider,
      bookingId: booking.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { error: "BK107", message: "Pembayaran belum bisa diverifikasi ke gateway. Coba lagi nanti." },
      { status: 503 },
    );
  }

  const expectedAmount = Math.round(Number(booking.amount_due_now));
  if (verified.status !== "PAID" || verified.reference !== orderId || verified.amount !== expectedAmount) {
    // FAILED, referensi atau jumlah beda. Pasti tidak cocok: tidak ada perubahan, 200 supaya gateway berhenti mengulang.
    console.warn("[webhooks] BK106 notifikasi lunas tidak cocok dengan API gateway", {
      provider,
      bookingId: booking.id,
      status: verified.status,
      amount: verified.amount,
      expectedAmount,
      referenceMatches: verified.reference === orderId,
    });
    return NextResponse.json({ ok: true });
  }

  // `.eq("status", "PENDING")` di query update (bukan hanya cek shouldMarkPaid
  // di atas) menutup race dua webhook untuk booking yang sama datang nyaris
  // bersamaan -- salah satu menang UPDATE-nya, yang lain affected rows = 0.
  // Ditegaskan lagi lewat route.test.ts kasus (c): update HARUS memuat
  // `.eq("status", "PENDING")`, bukan blind overwrite.
  const { data: updated, error: updateError } = await admin
    .from("bookings")
    .update({ status: "PAID", paid_at: new Date().toISOString() })
    .eq("id", booking.id)
    .eq("status", "PENDING")
    .select("id");

  if (updateError) {
    console.error("[webhooks] gagal update status booking ke PAID", {
      bookingId: booking.id,
      error: updateError,
    });
    return NextResponse.json({ error: "Gagal update booking" }, { status: 500 });
  }

  if (!updated?.length) {
    // Uang sudah masuk tetapi baris tidak lagi PENDING (cron membatalkannya
    // selama verifikasi, atau webhook lain menang). Jejak untuk pengembalian dana.
    console.warn("[webhooks] pembayaran terverifikasi tetapi booking tidak lagi PENDING, tidak diubah", {
      provider,
      bookingId: booking.id,
      orderId,
    });
    return NextResponse.json({ ok: true });
  }

  // PRD bagian 5B meminta message queue supaya respons 200 tetap cepat.
  // `after()` memberi hal yang sama tanpa infrastruktur tambahan: email/WA
  // dikirim setelah respons terkirim (lihat docs/DECISIONS.md #27).
  deps.onPaid(booking.id);

  await recordPaidSafely(deps, booking.id);
  return NextResponse.json({ ok: true });
}

/** qr_id pembayaran QR Xendit (bentuk 2022-07-31: `data.qr_id`). */
function xenditQrId(body: Record<string, unknown>): string {
  const data = body.data && typeof body.data === "object" ? (body.data as Record<string, unknown>) : body;
  return typeof data.qr_id === "string" ? data.qr_id : "";
}

/** Analitik tidak boleh menggagalkan webhook: kegagalan dicatat saja. Idempoten di sisi DB. */
async function recordPaidSafely(deps: WebhookDeps, bookingId: string) {
  try {
    const paidEventError = await deps.recordPaidEvent(bookingId);
    if (paidEventError) {
      console.error("[webhooks] gagal mencatat kejadian PAID funnel", { bookingId, error: paidEventError });
    }
  } catch (e) {
    console.error("[webhooks] gagal mencatat kejadian PAID funnel", { bookingId, error: e });
  }
}

/**
 * POST /api/webhooks/[provider]
 *
 * Tidak membaca raw body request (`request.text()`) -- tidak dibutuhkan:
 * signature Midtrans dihitung ulang dari field JSON individual (order_id +
 * status_code + gross_amount + ServerKey, lihat midtrans.ts), dan Xendit
 * memverifikasi lewat header `x-callback-token`, bukan HMAC atas raw bytes.
 * `request.json()` sudah cukup untuk kedua adapter yang ada.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> },
) {
  const { provider: rawProvider } = await params;
  const provider = parseProviderParam(rawProvider);

  if (!provider) {
    return NextResponse.json({ error: "Provider tidak dikenal" }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    const parsedBody: unknown = await request.json();
    if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
      throw new Error("bukan objek JSON");
    }
    body = parsedBody as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Body webhook harus objek JSON valid" }, { status: 400 });
  }

  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });

  // Pembayaran pesanan meja memakai referensi berawalan ord_; sisanya booking.
  const order = parseOrderWebhook(provider, body);
  if (order) return handleOrderWebhook(provider, order, body, headers);

  return handleWebhook(provider, body, headers);
}
