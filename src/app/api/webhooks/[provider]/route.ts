import { after, NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { notifyBookingPaid } from "@/lib/notify/dispatch";
import { handleOrderWebhook, parseOrderWebhook } from "@/lib/orders/webhook";
import { getAdapter } from "@/lib/payments";
import { loadMerchantCredential, type MerchantCredential } from "@/lib/payments/credentials";
import { merchantIsDemo } from "@/lib/demo/role";
import { isSandboxBlocked, SANDBOX_BLOCKED_CODE } from "@/lib/payments/environment";
import { isPaymentMethod } from "@/lib/payments/methods";
import { parseProviderParam } from "@/lib/payments/oauth-config";
import {
  PaymentUnverifiableError,
  verifyMidtransPayment,
  verifyXenditPayment,
  type VerifiedPayment,
} from "@/lib/payments/verify-payment";
import {
  extractProviderOrderId,
  mapProviderStatus,
  shouldMarkPaid,
} from "@/lib/payments/webhook-status";
import { isInvoiceMethod } from "@/lib/payments/xendit-methods";
import { createAdminClient } from "@/lib/supabase/admin";
import type { BookingPayment, BookingStatus, Database, PaymentProvider } from "@/types/database";

type BookingLookupRow = { id: string; merchant_id: string; status: BookingStatus; amount_due_now: number };
type PaymentLookupRow = Pick<
  BookingPayment,
  "id" | "merchant_id" | "booking_id" | "method" | "amount" | "status" | "gateway_txn"
>;
type SettleOutcome = Database["public"]["Functions"]["settle_booking_payment"]["Returns"];

type LookupChain<Row> = {
  eq(
    column: string,
    value: string,
  ): {
    eq(column: string, value: string): { maybeSingle(): Promise<{ data: Row | null; error: unknown }> };
  };
};

/**
 * Subset kecil dari `SupabaseClient<Database>` -- persis chain query yang
 * dipakai `handleWebhook` di bawah, tidak lebih. Ada supaya test bisa
 * menyuntik admin client palsu tanpa harus meniru seluruh tipe postgrest-js
 * (lihat route.test.ts). `defaultDeps` di bawah meng-cast klien admin
 * sungguhan ke tipe ini sekali di satu titik -- bukan berarti klien
 * sungguhan benar-benar terbatas segini, hanya bagian ini yang dipakai.
 */
type WebhookAdminClient = {
  from(table: "booking_payments"): { select(columns: string): LookupChain<PaymentLookupRow> };
  from(table: "bookings"): {
    select(columns: string): LookupChain<BookingLookupRow>;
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
  rpc(
    fn: "settle_booking_payment",
    args: { p_payment_id: string; p_amount: number; p_txn: string | null },
  ): PromiseLike<{ data: SettleOutcome | null; error: { code?: string; message?: string } | null }>;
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
  /** Akun demo boleh sandbox di produksi; gagal tertutup (false). */
  isDemoMerchant: (merchantId: string) => Promise<boolean>;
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
  isDemoMerchant: (id) => merchantIsDemo(createAdminClient(), id),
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
 *
 * Referensi dicari dulu di `booking_payments` (satu baris per kode bayar,
 * dilunasi `settle_booking_payment`). Tidak ada baris: kode dibuat aplikasi
 * lama selama jendela deploy, ditangani `handleLegacyWebhook`.
 */
export async function handleWebhook(
  provider: PaymentProvider,
  body: Record<string, unknown>,
  headers: Record<string, string>,
  deps: WebhookDeps = defaultDeps,
): Promise<NextResponse> {
  const reference = extractProviderOrderId(provider, body);
  if (!reference) {
    // Payload tidak punya order id yang bisa dikenali -- tidak ada booking
    // yang mungkin dicocokkan. Balas 200: payload semacam ini tidak akan
    // pernah valid, jadi retry gateway hanya buang-buang.
    console.warn("[webhooks] payload tanpa order id yang dikenali", { provider });
    return NextResponse.json({ ok: true });
  }

  const admin = deps.createAdminClient();
  const { data: payment, error: paymentError } = await admin
    .from("booking_payments")
    .select("id, merchant_id, booking_id, method, amount, status, gateway_txn")
    .eq("reference", reference)
    .eq("provider", provider)
    .maybeSingle();

  if (paymentError) {
    console.error("[webhooks] gagal memuat kode bayar", { provider, reference, error: paymentError });
    return NextResponse.json({ error: "Gagal memuat pembayaran" }, { status: 500 });
  }
  if (!payment) return handleLegacyWebhook(provider, reference, body, headers, deps, admin);

  const bookingId = payment.booking_id;
  const auth = await authenticate(provider, payment.merchant_id, bookingId, body, headers, deps);
  if (auth instanceof NextResponse) return auth;

  // Baris sudah lunas: notifikasi ulang adalah kesempatan kedua untuk
  // notifikasi dan funnel (keduanya idempoten), tanpa verifikasi ulang.
  if (payment.status === "PAID") {
    deps.onPaid(bookingId);
    await recordPaidSafely(deps, bookingId);
    return NextResponse.json({ ok: true });
  }
  // Sudah dicatat sebagai bayar ganda/telat: jejak pengembalian dana sudah ada.
  if (payment.status === "DUPLICATE") return NextResponse.json({ ok: true });

  if (mapProviderStatus(provider, body) !== "PAID") return NextResponse.json({ ok: true });

  // Booking berstatus apa pun (termasuk CANCELLED) tetap diverifikasi:
  // uang yang benar-benar masuk harus tercatat (LATE/DUPLICATE) untuk refund.
  const verified = await verifyAtGateway(
    provider,
    reference,
    xenditRef(payment.method, payment.gateway_txn, body),
    auth,
    deps,
    bookingId,
  );
  if (verified instanceof NextResponse) return verified;

  const expectedAmount = Number(payment.amount);
  if (verified.status !== "PAID" || verified.reference !== reference || verified.amount !== expectedAmount) {
    logMismatch(provider, bookingId, verified, reference, expectedAmount);
    return NextResponse.json({ ok: true });
  }

  const { data: outcome, error: settleError } = await admin.rpc("settle_booking_payment", {
    p_payment_id: payment.id,
    p_amount: verified.amount,
    p_txn: verified.transactionId,
  });

  if (settleError) {
    // Kode settle sengaja tidak lewat mapBookingError: P0002 di sana berarti kuota.
    if (settleError.code === "55P03") {
      console.warn("[webhooks] BUSY kunci merchant penuh saat melunasi, gateway diminta mengulang", {
        provider,
        bookingId,
        paymentId: payment.id,
      });
      return NextResponse.json({ error: "BUSY", message: "Sedang ramai, coba lagi sebentar." }, { status: 503 });
    }
    if (settleError.code === "P0002" || settleError.code === "BK102") {
      // P0002: baris hilang di antara lookup dan settle. BK102: nominal beda di SQL.
      // Mengulang tidak mengubah apa pun; butuh pemeriksaan manual.
      console.error(`[webhooks] ${settleError.code} kode bayar tidak bisa dilunasi`, {
        provider,
        bookingId,
        paymentId: payment.id,
      });
      return NextResponse.json({ ok: true });
    }
    console.error("[webhooks] gagal melunasi kode bayar", { provider, bookingId, paymentId: payment.id, error: settleError });
    return NextResponse.json({ error: "Gagal update booking" }, { status: 500 });
  }

  if (outcome === "PAID" || outcome === "ALREADY") {
    // PRD bagian 5B meminta message queue supaya respons 200 tetap cepat.
    // `after()` memberi hal yang sama tanpa infrastruktur tambahan: email/WA
    // dikirim setelah respons terkirim (lihat docs/DECISIONS.md #27).
    // ALREADY: webhook lain menang; kesempatan kedua, dijaga notification_log.
    deps.onPaid(bookingId);
    await recordPaidSafely(deps, bookingId);
    return NextResponse.json({ ok: true });
  }

  // DUPLICATE (booking sudah lunas lewat kode lain) atau LATE (booking sudah
  // batal): uang masuk tetapi booking tidak berubah. Jejak untuk pengembalian dana.
  console.warn(`[webhooks] ${outcome} pembayaran terverifikasi tetapi booking tidak dilunasi lewat kode ini`, {
    provider,
    bookingId,
    paymentId: payment.id,
  });
  return NextResponse.json({ ok: true });
}

/**
 * Jalur lama: kode QRIS yang dibuat aplikasi sebelum `booking_payments`
 * (referensi di `bookings.payment_reference`). Hanya booking PENDING yang
 * dilunasi, lewat UPDATE bersyarat.
 */
async function handleLegacyWebhook(
  provider: PaymentProvider,
  orderId: string,
  body: Record<string, unknown>,
  headers: Record<string, string>,
  deps: WebhookDeps,
  admin: WebhookAdminClient,
): Promise<NextResponse> {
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

  const auth = await authenticate(provider, booking.merchant_id, booking.id, body, headers, deps);
  if (auth instanceof NextResponse) return auth;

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

  // Kode lama selalu QRIS.
  const verified = await verifyAtGateway(
    provider,
    orderId,
    { kind: "qr", id: xenditQrId(body) },
    auth,
    deps,
    booking.id,
  );
  if (verified instanceof NextResponse) return verified;

  const expectedAmount = Math.round(Number(booking.amount_due_now));
  if (verified.status !== "PAID" || verified.reference !== orderId || verified.amount !== expectedAmount) {
    logMismatch(provider, booking.id, verified, orderId, expectedAmount);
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

  deps.onPaid(booking.id);
  await recordPaidSafely(deps, booking.id);
  return NextResponse.json({ ok: true });
}

/**
 * Kredensial merchant, signature, dan cek sandbox. Mengembalikan kredensial
 * bila notifikasi boleh diproses, atau respons akhir bila tidak.
 */
async function authenticate(
  provider: PaymentProvider,
  merchantId: string,
  bookingId: string,
  body: Record<string, unknown>,
  headers: Record<string, string>,
  deps: WebhookDeps,
): Promise<MerchantCredential | NextResponse> {
  // Signature diverifikasi dengan Server Key/token milik MERCHANT PEMILIK
  // booking ini (bukan kredensial global) -- setiap merchant punya
  // kredensial payment gateway sendiri.
  const credential = await deps.loadMerchantCredential(merchantId, provider);
  if (!credential) {
    // Koneksi merchant sudah tidak ACTIVE (dicabut/kedaluwarsa) -- signature
    // tidak bisa diverifikasi sama sekali. Diperlakukan sebagai tidak valid,
    // bukan error server.
    console.error("[webhooks] kredensial merchant tidak ditemukan/tidak aktif", { provider, merchantId });
    return NextResponse.json({ error: "Kredensial tidak ditemukan" }, { status: 401 });
  }

  // Batas keamanan utama endpoint ini -- webhook palsu (signature tidak
  // cocok) TIDAK BOLEH bisa mengubah status booking apa pun. Verifikasi
  // ini WAJIB terjadi sebelum baris UPDATE atau settle mana pun -- lihat
  // route.test.ts kasus (a): signature tidak valid harus 401 dan nol
  // panggilan UPDATE.
  const validSignature = deps.getAdapter(provider).verifyWebhookSignature({
    body,
    headers,
    credential: credential.credential,
    webhookToken: credential.webhookToken,
  });
  if (!validSignature) {
    console.warn("[webhooks] signature tidak valid", { provider, bookingId });
    return NextResponse.json({ error: "Signature tidak valid" }, { status: 401 });
  }

  // Koneksi uji di produksi live-only tidak pernah boleh menandai lunas:
  // tanpa verifikasi dan tanpa UPDATE, 200 supaya gateway berhenti mengulang.
  // Cari demo_role hanya bila aturan global memblokir (koneksi SANDBOX di produksi).
  if (isSandboxBlocked(credential.environment) && !(await deps.isDemoMerchant(merchantId))) {
    console.warn(`[webhooks] ${SANDBOX_BLOCKED_CODE} notifikasi dari koneksi sandbox diabaikan`, {
      provider,
      bookingId,
    });
    return NextResponse.json({ ok: true });
  }
  return credential;
}

/**
 * Isi notifikasi tidak dipercaya (M1, M2): Midtrans tidak menandatangani
 * transaction_status, Xendit tidak menandatangani apa pun. Status, jumlah,
 * dan referensi diambil ulang dari API gateway dengan kunci merchant.
 * Midtrans per referensi; Xendit per `xenditRef`. Mengembalikan 503 BK107
 * bila belum bisa dipastikan.
 */
async function verifyAtGateway(
  provider: PaymentProvider,
  reference: string,
  xendit: XenditRef,
  credential: MerchantCredential,
  deps: WebhookDeps,
  bookingId: string,
): Promise<VerifiedPayment | NextResponse> {
  try {
    const verified =
      provider === "MIDTRANS"
        ? await verifyMidtransPayment(reference, credential.credential, deps.fetch, credential.environment)
        : await verifyXenditPayment(xendit, credential.credential, deps.fetch);
    // Notifikasi lunas bisa tiba sebelum API status gateway ikut mencatatnya:
    // PENDING belum bukti tidak lunas, jadi diulang (503) alih-alih dibuang.
    if (verified.status === "PENDING") throw new PaymentUnverifiableError("API gateway masih mencatat PENDING");
    return verified;
  } catch (error) {
    // Gangguan sementara, status masih PENDING, atau payload tak terbaca (mis. tanpa qr_id): 503
    // supaya gateway mengirim ulang dan kegagalannya terlihat di dashboard.
    console.error("[webhooks] BK107 pembayaran tidak bisa diverifikasi ke gateway", {
      provider,
      bookingId,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { error: "BK107", message: "Pembayaran belum bisa diverifikasi ke gateway. Coba lagi nanti." },
      { status: 503 },
    );
  }
}

/** BK106: FAILED, referensi atau jumlah beda. Pasti tidak cocok: tanpa perubahan, 200 supaya gateway berhenti mengulang. */
function logMismatch(
  provider: PaymentProvider,
  bookingId: string,
  verified: VerifiedPayment,
  reference: string,
  expectedAmount: number,
) {
  console.warn("[webhooks] BK106 notifikasi lunas tidak cocok dengan API gateway", {
    provider,
    bookingId,
    status: verified.status,
    amount: verified.amount,
    expectedAmount,
    referenceMatches: verified.reference === reference,
  });
}

type XenditRef = Parameters<typeof verifyXenditPayment>[0];

/**
 * Objek Xendit yang ditanya per metode baris. Id dari `gateway_txn` (disimpan
 * saat charge dibuat) didahulukan; id di body hanya untuk baris hasil backfill.
 * Permintaan bayar v3 memakai `data.payment_request_id`, bukan `data.payment_id`.
 */
function xenditRef(method: string, gatewayTxn: string | null, body: Record<string, unknown>): XenditRef {
  if (method === "qris") return { kind: "qr", id: gatewayTxn ?? xenditQrId(body) };
  if (isPaymentMethod(method) && isInvoiceMethod(method)) {
    return { kind: "invoice", id: gatewayTxn ?? (typeof body.id === "string" ? body.id : "") };
  }
  const data = body.data && typeof body.data === "object" ? (body.data as Record<string, unknown>) : body;
  return {
    kind: "payment_request",
    id: gatewayTxn ?? (typeof data.payment_request_id === "string" ? data.payment_request_id : ""),
  };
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
