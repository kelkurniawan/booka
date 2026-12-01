import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

import type { PaymentEnvironment } from "@/types/database";

import { ChargeRejectedError } from "./errors";
import {
  isSnapMethod,
  midtransChargeBody,
  midtransCustomExpiry,
  midtransDisplay,
} from "./midtrans-methods";
import type {
  CancelParams,
  Charge,
  ChargeParams,
  Checkout,
  CheckoutParams,
  PaymentProviderAdapter,
  QrisCharge,
  QrisChargeParams,
  VerifyWebhookSignatureParams,
} from "./types";

// Batas waktu fetch pembuatan charge, checkout, dan pembatalan.
const FETCH_TIMEOUT_MS = 15_000;

export { midtransCustomExpiry };

const BASE_URL_SANDBOX = "https://api.sandbox.midtrans.com/v2";
const BASE_URL_PRODUCTION = "https://api.midtrans.com/v2";

/**
 * Base URL Core API Midtrans berdasarkan `environment` BARIS koneksi
 * merchant — bukan `MIDTRANS_ENV` di env var proses. Lihat
 * docs/DECISIONS.md bagian 3: env var proses hanya konfigurasi level-proses;
 * kolom `environment` per merchant yang menang kalau keduanya berbeda.
 */
export function getMidtransBaseUrl(environment: PaymentEnvironment): string {
  return environment === "PRODUCTION" ? BASE_URL_PRODUCTION : BASE_URL_SANDBOX;
}

/** Midtrans: HTTP Basic, username = Server Key, password kosong. */
function basicAuthHeader(serverKey: string): string {
  return `Basic ${Buffer.from(`${serverKey}:`).toString("base64")}`;
}

type MidtransChargeResponse = {
  status_code?: string;
  status_message?: string;
  transaction_id: string;
  order_id: string;
  qr_string?: string;
  expiry_time?: string;
  actions?: { name: string; method: string; url: string }[];
};

/**
 * Pemeriksaan jawaban charge Core API; mengembalikan status_code yang diterima.
 */
function assertCoreAccepted(response: Response, body: { status_code?: string; status_message?: string }): string {
  // HTTP non-2xx: gateway MENJAWAB dan MENOLAK secara definitif -- beda
  // dengan fetch() yang melempar (jaringan putus/timeout), yang tetap Error
  // biasa dan tidak pernah sampai baris ini. Lihat ChargeRejectedError.
  if (!response.ok) {
    const providerMessage = body.status_message ?? "tidak diketahui";
    throw new ChargeRejectedError(
      "MIDTRANS",
      `Midtrans charge gagal (HTTP ${response.status}): ${providerMessage}`,
      providerMessage,
      body.status_code ?? String(response.status),
    );
  }

  // Midtrans MEMBALAS HTTP 200 walau charge-nya gagal -- status sebenarnya
  // ada di `status_code` dalam body. Contoh nyata yang sempat lolos ke
  // produksi: `{"status_code":"402","status_message":"Payment channel is not
  // activated."}` dengan HTTP 200. Karena dulu hanya `response.ok` yang
  // diperiksa, kegagalan itu dianggap sukses, `qrString` jatuh ke string
  // kosong, dan booking tersimpan dalam keadaan MUSTAHIL DIBAYAR -- tanpa
  // memicu pembatalan kompensasi di POST /api/bookings, karena tidak ada
  // yang dilempar.
  //
  // 201 = transaksi dibuat, menunggu pembayaran (jalur normal QRIS).
  // 200 = sukses langsung. Selain itu error, apa pun kode HTTP-nya.
  const statusCode = body.status_code ?? "";
  if (statusCode !== "201" && statusCode !== "200") {
    const providerMessage = body.status_message ?? "tidak diketahui";
    throw new ChargeRejectedError(
      "MIDTRANS",
      `Midtrans charge gagal (status_code ${statusCode || "kosong"}): ${providerMessage}`,
      providerMessage,
      statusCode || null,
    );
  }
  return statusCode;
}

async function createQrisCharge(params: QrisChargeParams): Promise<QrisCharge> {
  const baseUrl = getMidtransBaseUrl(params.environment);

  const response = await fetch(`${baseUrl}/charge`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: basicAuthHeader(params.credential),
      // Webhook transaksi ini ke Marky, apa pun isi Payment Notification URL
      // di dashboard merchant. Tanpa ini booking lunas tetap PENDING lalu
      // dibatalkan cron cancel-unpaid.
      ...(params.notificationUrl ? { "X-Override-Notification": params.notificationUrl } : {}),
    },
    body: JSON.stringify({
      payment_type: "qris",
      transaction_details: {
        order_id: params.orderId,
        gross_amount: params.amount,
      },
      custom_expiry: midtransCustomExpiry(params.expiresAt),
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  const body = (await response.json()) as MidtransChargeResponse;

  const statusCode = assertCoreAccepted(response, body);

  const qrAction = body.actions?.find((action) => action.name === "generate-qr-code");
  const qrString = body.qr_string ?? qrAction?.url ?? "";

  // Penjaga terakhir: charge yang "sukses" tapi tidak membawa QR sama saja
  // dengan booking yang tidak bisa dibayar. Lebih baik gagal keras di sini
  // supaya booking-nya dibatalkan, daripada pelanggan menatap panel kosong.
  if (!qrString) {
    const providerMessage =
      "Charge berhasil tapi tidak mengembalikan QRIS (tidak ada qr_string maupun action generate-qr-code).";
    throw new ChargeRejectedError(
      "MIDTRANS",
      `Midtrans charge berhasil tapi tidak mengembalikan QRIS ` +
        `(tidak ada qr_string maupun action generate-qr-code).`,
      providerMessage,
      statusCode || null,
    );
  }

  return {
    provider: "MIDTRANS",
    transactionId: body.transaction_id,
    orderId: body.order_id,
    qrString,
    expiresAt: body.expiry_time ?? null,
  };
}

export function getSnapUrl(environment: PaymentEnvironment): string {
  const host = environment === "PRODUCTION" ? "https://app.midtrans.com" : "https://app.sandbox.midtrans.com";
  return `${host}/snap/v1/transactions`;
}

async function createCheckout(params: CheckoutParams): Promise<Checkout> {
  const minutes = Math.max(1, Math.floor(params.expiresInSeconds / 60));
  const response = await fetch(getSnapUrl(params.environment), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: basicAuthHeader(params.credential),
      // Header ini tidak disebut di dokumentasi Snap; halaman Pembayaran tetap
      // meminta merchant mengisi Payment Notification URL.
      ...(params.notificationUrl ? { "X-Override-Notification": params.notificationUrl } : {}),
    },
    body: JSON.stringify({
      transaction_details: { order_id: params.reference, gross_amount: params.amount },
      // expiry membatasi transaksi, page_expiry membatasi halaman bayarnya.
      expiry: { unit: "minutes", duration: minutes },
      page_expiry: { unit: "minutes", duration: minutes },
      callbacks: { finish: params.returnUrl },
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  const body = (await response.json()) as { token?: string; redirect_url?: string; error_messages?: string[] };
  if (!response.ok || !body.redirect_url) {
    const providerMessage = body.error_messages?.join("; ") ?? "tidak diketahui";
    throw new ChargeRejectedError(
      "MIDTRANS",
      `Midtrans Snap gagal (HTTP ${response.status}): ${providerMessage}`,
      providerMessage,
      String(response.status),
    );
  }
  // transaction_id baru ada di notifikasi, setelah tamu memilih kanal bayar.
  return { checkoutUrl: body.redirect_url, transactionId: null };
}

async function createCharge(params: ChargeParams): Promise<Charge> {
  const { method, reference } = params;
  if (method === "qris") {
    const qris = await createQrisCharge({
      orderId: reference,
      amount: params.amount,
      environment: params.environment,
      credential: params.credential,
      expiresAt: params.expiresAt,
      notificationUrl: params.notificationUrl,
    });
    return {
      provider: "MIDTRANS",
      reference,
      transactionId: qris.transactionId,
      display: { kind: "qr", qrString: qris.qrString },
    };
  }

  const snap = isSnapMethod(method);
  const response = await fetch(snap ? getSnapUrl(params.environment) : `${getMidtransBaseUrl(params.environment)}/charge`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: basicAuthHeader(params.credential),
      ...(params.notificationUrl ? { "X-Override-Notification": params.notificationUrl } : {}),
    },
    body: JSON.stringify(midtransChargeBody(params, Date.now())),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const body = (await response.json()) as Record<string, unknown> & {
    status_code?: string;
    status_message?: string;
    error_messages?: string[];
  };

  if (snap) {
    if (!response.ok) {
      const providerMessage = body.error_messages?.join("; ") ?? "tidak diketahui";
      throw new ChargeRejectedError(
        "MIDTRANS",
        `Midtrans Snap gagal (HTTP ${response.status}): ${providerMessage}`,
        providerMessage,
        String(response.status),
      );
    }
    // Snap tidak punya status_code di jawaban sukses; redirect_url wajib ada (dicek midtransDisplay).
    // transaction_id baru ada di notifikasi, setelah tamu memilih kanal bayar.
    return { provider: "MIDTRANS", reference, transactionId: null, display: midtransDisplay(method, body) };
  }

  assertCoreAccepted(response, body);
  return {
    provider: "MIDTRANS",
    reference,
    transactionId: typeof body.transaction_id === "string" ? body.transaction_id : null,
    display: midtransDisplay(method, body),
  };
}

/**
 * Kedaluwarsakan transaksi: POST /v2/{order_id}/expire, berlaku untuk Core API
 * dan Snap (https://docs.midtrans.com/reference/expire-transaction). Midtrans
 * sering membalas HTTP 200 dengan status_code di body, jadi keduanya dibaca.
 * 404 = transaksi tidak pernah dibuat, sama dengan sudah batal.
 */
async function cancelCharge(params: CancelParams): Promise<"CANCELLED" | "UNSUPPORTED"> {
  const response = await fetch(`${getMidtransBaseUrl(params.environment)}/${encodeURIComponent(params.reference)}/expire`, {
    method: "POST",
    headers: { Accept: "application/json", Authorization: basicAuthHeader(params.credential) },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (response.status >= 500) throw new Error(`Midtrans expire gagal (HTTP ${response.status})`);
  const body = (await response.json().catch(() => ({}))) as { status_code?: string };
  const code = body.status_code ?? String(response.status);
  // Snap: 404 hanya berarti tamu belum memilih kanal; redirect_url tetap bisa dibayar sampai page_expiry.
  if (code === "404") return isSnapMethod(params.method) ? "UNSUPPORTED" : "CANCELLED";
  if (code === "200" || code === "407") return "CANCELLED";
  // 412: status transaksi tidak bisa diubah (mis. sudah lunas).
  if (code === "412") return "UNSUPPORTED";
  throw new Error(`Midtrans expire gagal (status_code ${code})`);
}

/**
 * Verifikasi signature webhook Midtrans:
 *   signature_key = SHA512(order_id + status_code + gross_amount + server_key)
 *
 * Dibandingkan lewat `timingSafeEqual`, bukan `===` — perbandingan string
 * biasa berhenti di karakter pertama yang beda, sehingga waktu eksekusinya
 * membocorkan berapa banyak karakter awal yang sudah cocok (timing attack).
 */
function verifyWebhookSignature({ body, credential }: VerifyWebhookSignatureParams): boolean {
  const orderId = typeof body.order_id === "string" ? body.order_id : "";
  const statusCode = typeof body.status_code === "string" ? body.status_code : "";
  const grossAmount = typeof body.gross_amount === "string" ? body.gross_amount : "";
  const signatureKey = typeof body.signature_key === "string" ? body.signature_key : "";

  if (!orderId || !statusCode || !grossAmount || !signatureKey) return false;

  const expected = createHash("sha512")
    .update(orderId + statusCode + grossAmount + credential)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(signatureKey, "utf8");

  // timingSafeEqual melempar kalau panjang buffer beda — signature_key
  // dengan panjang salah jelas invalid, tapi harus dicek dulu sebelum
  // dibandingkan supaya tidak throw.
  if (expectedBuf.length !== actualBuf.length) return false;

  return timingSafeEqual(expectedBuf, actualBuf);
}

export const midtransAdapter: PaymentProviderAdapter = {
  provider: "MIDTRANS",
  createQrisCharge,
  createCheckout,
  createCharge,
  cancelCharge,
  verifyWebhookSignature,
};
