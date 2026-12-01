import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

import type { PaymentEnvironment } from "@/types/database";

import { ChargeRejectedError, qrWindowSeconds } from "./errors";
import type {
  Checkout,
  CheckoutParams,
  PaymentProviderAdapter,
  QrisCharge,
  QrisChargeParams,
  VerifyWebhookSignatureParams,
} from "./types";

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
 * `custom_expiry` Core API (https://docs.midtrans.com/docs/coreapi-advanced-features):
 * order_time WIB "YYYY-MM-DD HH:MM:SS +0700" dibulatkan ke bawah, durasi detik
 * dibulatkan ke bawah, jadi QR berakhir paling lambat pada `expiresAt`.
 * Melempar bila sisa waktu di bawah minimum gateway (lihat qrWindowSeconds).
 */
export function midtransCustomExpiry(expiresAt: string, nowMs = Date.now()) {
  const wib = new Date(nowMs + 7 * 3_600_000).toISOString().replace("T", " ").slice(0, 19);
  return {
    order_time: `${wib} +0700`,
    expiry_duration: qrWindowSeconds(expiresAt, nowMs),
    unit: "second",
  };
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
  });

  const body = (await response.json()) as MidtransChargeResponse;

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
  const minutes = Math.max(1, Math.ceil(params.expiresInSeconds / 60));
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
  verifyWebhookSignature,
};
