import "server-only";

import { timingSafeEqual } from "node:crypto";

import type { PaymentEnvironment } from "@/types/database";

import { ChargeRejectedError } from "./errors";
import type { PaymentMethod } from "./methods";
import { isInvoiceMethod, xenditChargeRequest, xenditDisplay, xenditExpiresAt, xenditTransactionId, XENDIT_PAYMENT_API_VERSION } from "./xendit-methods";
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

const BASE_URL = "https://api.xendit.co";
const FETCH_TIMEOUT_MS = 15_000;

/**
 * Versi QR Codes API yang dipakai membuat QR dan memverifikasi ulang
 * pembayarannya. Callback versi ini berbentuk `{ event, data: { qr_id,
 * reference_id, ... } }`; tanpa header ini akun bisa jatuh ke versi lama.
 */
export const XENDIT_QR_API_VERSION = "2022-07-31";

/**
 * Xendit TIDAK punya base URL terpisah untuk sandbox/produksi seperti
 * Midtrans — environment ditentukan oleh PREFIKS Secret Key yang dipakai
 * (`xnd_development_...` vs `xnd_production_...`), bukan oleh URL API.
 *
 * Fungsi ini tetap menerima `environment` supaya signature-nya seragam
 * dengan `getMidtransBaseUrl` dan tetap sesuai prinsip di
 * docs/DECISIONS.md bagian 3 (kolom `environment` baris koneksi yang jadi
 * sumber kebenaran) — tapi nilainya sengaja tidak memengaruhi URL yang
 * dikembalikan, karena memang begitu cara kerja API Xendit.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- parameter dipertahankan supaya signature seragam dengan getMidtransBaseUrl(environment).
export function getXenditBaseUrl(environment: PaymentEnvironment): string {
  return BASE_URL;
}

/** Xendit: HTTP Basic, username = Secret Key, password kosong — sama seperti Midtrans. */
function basicAuthHeader(secretKey: string): string {
  return `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`;
}

type XenditQrCodeResponse = {
  id: string;
  reference_id: string;
  qr_string?: string;
  expires_at?: string;
  error_code?: string;
  message?: string;
};

export { xenditExpiresAt };

async function createQrisCharge(params: QrisChargeParams): Promise<QrisCharge> {
  const baseUrl = getXenditBaseUrl(params.environment);

  const response = await fetch(`${baseUrl}/qr_codes`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: basicAuthHeader(params.credential),
      "api-version": XENDIT_QR_API_VERSION,
    },
    body: JSON.stringify({
      reference_id: params.orderId,
      type: "DYNAMIC",
      currency: "IDR",
      amount: params.amount,
      channel_code: "QRIS",
      // Tanpa ini QR dinamis berlaku 48 jam.
      expires_at: xenditExpiresAt(params.expiresAt),
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  const body = (await response.json()) as XenditQrCodeResponse;

  // HTTP non-2xx: gateway MENJAWAB dan MENOLAK secara definitif. Beda dengan
  // Midtrans, Xendit tidak punya kuirk "HTTP 200 tapi body-nya gagal" --
  // response.ok sudah cukup jadi satu-satunya sinyal penolakan definitif di
  // sini. Kegagalan jaringan/timeout (fetch() melempar) tidak pernah sampai
  // baris ini, tetap Error biasa. Lihat ChargeRejectedError.
  if (!response.ok) {
    const providerMessage = body.message ?? body.error_code ?? "tidak diketahui";
    throw new ChargeRejectedError(
      "XENDIT",
      `Xendit QR charge gagal (HTTP ${response.status}): ${providerMessage}`,
      providerMessage,
      body.error_code ?? String(response.status),
    );
  }

  return {
    provider: "XENDIT",
    transactionId: body.id,
    orderId: body.reference_id,
    qrString: body.qr_string ?? "",
    expiresAt: body.expires_at ?? null,
  };
}

async function createCheckout(params: CheckoutParams): Promise<Checkout> {
  const response = await fetch(`${getXenditBaseUrl(params.environment)}/v2/invoices`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: basicAuthHeader(params.credential) },
    body: JSON.stringify({
      external_id: params.reference,
      amount: params.amount,
      currency: "IDR",
      description: params.description,
      invoice_duration: params.expiresInSeconds,
      success_redirect_url: params.returnUrl,
      failure_redirect_url: params.returnUrl,
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  const body = (await response.json()) as {
    id?: string;
    invoice_url?: string;
    message?: string;
    error_code?: string;
  };
  if (!response.ok || !body.invoice_url) {
    const providerMessage = body.message ?? body.error_code ?? "tidak diketahui";
    throw new ChargeRejectedError(
      "XENDIT",
      `Xendit invoice gagal (HTTP ${response.status}): ${providerMessage}`,
      providerMessage,
      body.error_code ?? String(response.status),
    );
  }
  return { checkoutUrl: body.invoice_url, transactionId: body.id ?? null };
}

/**
 * Verifikasi webhook Xendit: bandingkan header `x-callback-token` terhadap
 * token verifikasi webhook TERSENDIRI milik merchant (`webhookToken`) --
 * nilai yang merchant atur sendiri lewat dashboard Xendit (Settings ->
 * Webhooks), bukan turunan dari Secret Key API (`credential`). Kolomnya
 * `private.payment_credentials.webhook_token_encrypted`, lihat
 * supabase/migrations/20260813120100_webhook_token_credential.sql.
 *
 * Kalau merchant belum mengisi token webhook, verifikasi TIDAK PERNAH jatuh
 * balik diam-diam ke Secret Key -- itu yang membuat webhook Xendit asli
 * sebelumnya selalu gagal (401), lihat riwayat di migration di atas. Di sini
 * cukup ditolak dengan alasan yang jelas di log.
 */
function verifyWebhookSignature({
  headers,
  webhookToken,
}: VerifyWebhookSignatureParams): boolean {
  const token = headers["x-callback-token"];
  if (!token) return false;

  if (!webhookToken) {
    console.warn(
      "[xendit] verifyWebhookSignature: merchant belum mengisi Callback Token webhook, ditolak",
    );
    return false;
  }

  const expectedBuf = Buffer.from(webhookToken, "utf8");
  const actualBuf = Buffer.from(token, "utf8");

  if (expectedBuf.length !== actualBuf.length) return false;

  return timingSafeEqual(expectedBuf, actualBuf);
}

async function createCharge(params: ChargeParams): Promise<Charge> {
  if (params.method === "qris") {
    const qr = await createQrisCharge({ ...params, orderId: params.reference });
    return { provider: "XENDIT", reference: params.reference, transactionId: qr.transactionId, display: { kind: "qr", qrString: qr.qrString } };
  }
  const request = xenditChargeRequest(params);
  const response = await fetch(`${getXenditBaseUrl(params.environment)}${request.path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: basicAuthHeader(params.credential), ...request.headers },
    body: JSON.stringify(request.body),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const providerMessage = String(body.message ?? body.error_code ?? "tidak diketahui");
    throw new ChargeRejectedError(
      "XENDIT",
      `Xendit charge ${params.method} gagal (HTTP ${response.status}): ${providerMessage}`,
      providerMessage,
      typeof body.error_code === "string" ? body.error_code : String(response.status),
    );
  }
  return {
    provider: "XENDIT",
    reference: params.reference,
    transactionId: xenditTransactionId(params.method, body) || null,
    display: xenditDisplay(params.method, body),
  };
}

/**
 * Invoice: POST /invoices/{id}/expire! (https://developers.xendit.co/api-reference/#expire-invoice).
 * Permintaan bayar: POST /v3/payment_requests/{id}/cancel. QR dinamis tidak bisa dibatalkan.
 * 404 dianggap sudah tidak ada; 4xx lain (sudah lunas/berakhir) UNSUPPORTED; 5xx melempar.
 */
async function cancelCharge(params: CancelParams): Promise<"CANCELLED" | "UNSUPPORTED"> {
  const method: PaymentMethod = params.method;
  if (method === "qris" || !params.transactionId) return "UNSUPPORTED";
  const id = encodeURIComponent(params.transactionId);
  const invoice = isInvoiceMethod(method);
  const response = await fetch(
    `${getXenditBaseUrl(params.environment)}${invoice ? `/invoices/${id}/expire!` : `/v3/payment_requests/${id}/cancel`}`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: basicAuthHeader(params.credential),
        ...(invoice ? {} : { "api-version": XENDIT_PAYMENT_API_VERSION }),
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    },
  );
  if (response.ok || response.status === 404) return "CANCELLED";
  if (response.status >= 500 || response.status === 401 || response.status === 429) throw new Error(`Xendit batal gagal (HTTP ${response.status})`);
  return "UNSUPPORTED";
}

export const xenditAdapter: PaymentProviderAdapter = {
  provider: "XENDIT",
  createQrisCharge,
  createCheckout,
  verifyWebhookSignature,
  createCharge,
  cancelCharge,
};
