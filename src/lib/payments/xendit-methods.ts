import "server-only";

import { ChargeRejectedError, qrWindowSeconds } from "./errors";
import { METHOD_INFO, type PaymentMethod } from "./methods";
import type { ChargeParams, PaymentDisplay } from "./types";

/**
 * Payments API v3 (Payment Requests), versi yang dipakai untuk VA dan e-wallet.
 * Xendit menyarankan v3 untuk pembayaran baru; v2 `/payment_requests` digantikan
 * (https://docs.xendit.co/docs/migrate-payment-api-v2-to-v3).
 * Buat: https://docs.xendit.co/apidocs/create-payment-request (`api-version` hanya "2024-11-11")
 * Ambil: https://docs.xendit.co/apidocs/get-payment-request
 * Batal: https://docs.xendit.co/apidocs/cancel-payment-request
 * Webhook: https://docs.xendit.co/apidocs/payment-webhook-notification
 * (event `payment.capture`; `data.reference_id` dan `data.payment_request_id`).
 */
export const XENDIT_PAYMENT_API_VERSION = "2024-11-11";

/**
 * `expires_at` ISO 8601 UTC "YYYY-MM-DDTHH:mm:ssZ" (QR Codes API 2022-07-31,
 * https://archive.developers.xendit.co/api-reference/; sama untuk VA v3).
 * Dibulatkan ke bawah ke detik penuh supaya tidak melewati `expiresAt`.
 */
export function xenditExpiresAt(expiresAt: string, nowMs = Date.now()): string {
  qrWindowSeconds(expiresAt, nowMs);
  return new Date(Math.floor(Date.parse(expiresAt) / 1000) * 1000).toISOString().replace(".000Z", "Z");
}

/** Nomor Indonesia ke E.164: `0812...`, `62812...`, `812...` jadi `+62812...`. */
export function normalizeIdPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("62")) return `+${digits}`;
  return `+62${digits.replace(/^0/, "")}`;
}

/** Metode yang dibayar di halaman Invoice Xendit. */
const INVOICE_METHOD: Partial<Record<PaymentMethod, string>> = {
  card: "CREDIT_CARD",
  alfamart: "ALFAMART",
  indomaret: "INDOMARET",
};

const VA_CHANNEL: Partial<Record<PaymentMethod, { code: string; bank: string }>> = {
  va_bca: { code: "BCA_VIRTUAL_ACCOUNT", bank: "bca" },
  va_bni: { code: "BNI_VIRTUAL_ACCOUNT", bank: "bni" },
  va_bri: { code: "BRI_VIRTUAL_ACCOUNT", bank: "bri" },
  va_mandiri: { code: "MANDIRI_VIRTUAL_ACCOUNT", bank: "mandiri" },
  va_permata: { code: "PERMATA_VIRTUAL_ACCOUNT", bank: "permata" },
};

const EWALLET_CHANNEL: Partial<Record<PaymentMethod, string>> = { shopeepay: "SHOPEEPAY", dana: "DANA", ovo: "OVO" };

/** true bila dibayar lewat Invoice (bukan Payment Request). */
export function isInvoiceMethod(method: PaymentMethod): boolean {
  return !METHOD_INFO[method].inline;
}

export type XenditRequest = { path: string; headers: Record<string, string>; body: Record<string, unknown> };

/**
 * Request pembuatan charge per metode. `qris` tidak lewat sini (memakai QR Codes API yang ada).
 * Invoice: https://developers.xendit.co/api-reference/#create-invoice (`payment_methods`, `invoice_duration` detik).
 * VA: `type: "PAY"` = nomor sekali pakai bernominal tepat; `channel_properties.display_name` dan `expires_at`
 * (https://docs.xendit.co/docs/bri-virtual-account, "Set Expiry", "Customize Display Name").
 */
export function xenditChargeRequest(params: ChargeParams, nowMs = Date.now()): XenditRequest {
  const { method } = params;
  const invoiceMethod = INVOICE_METHOD[method];
  if (invoiceMethod) {
    return {
      path: "/v2/invoices",
      headers: {},
      body: {
        external_id: params.reference,
        amount: params.amount,
        currency: "IDR",
        description: params.description,
        invoice_duration: qrWindowSeconds(params.expiresAt, nowMs),
        payment_methods: [invoiceMethod],
        success_redirect_url: params.returnUrl,
        failure_redirect_url: params.returnUrl,
      },
    };
  }

  const base = {
    reference_id: params.reference,
    type: "PAY",
    country: "ID",
    currency: "IDR",
    request_amount: params.amount,
    description: params.description,
  };
  const headers = { "api-version": XENDIT_PAYMENT_API_VERSION };

  const va = VA_CHANNEL[method];
  if (va) {
    return {
      path: "/v3/payment_requests",
      headers,
      body: {
        ...base,
        channel_code: va.code,
        // Nama tampilan VA dibatasi pendek oleh bank.
        channel_properties: { display_name: params.customerName.slice(0, 20), expires_at: xenditExpiresAt(params.expiresAt, nowMs) },
      },
    };
  }

  const wallet = EWALLET_CHANNEL[method];
  if (!wallet) throw new Error(`Metode ${method} tidak dibentuk lewat xenditChargeRequest`);
  const returns = { success_return_url: params.returnUrl, failure_return_url: params.returnUrl };
  return {
    path: "/v3/payment_requests",
    headers,
    body: {
      ...base,
      channel_code: wallet,
      // OVO mendorong notifikasi ke nomor ini, jadi wajib.
      channel_properties: method === "ovo" ? { mobile_number: normalizeIdPhone(params.customerPhone) } : returns,
    },
  };
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function reject(message: string, body: Record<string, unknown>): never {
  throw new ChargeRejectedError("XENDIT", `Xendit charge berhasil tapi ${message}`, message, str(body.error_code) || null);
}

type Action = { descriptor?: string; value?: string };
function action(body: Record<string, unknown>, descriptor: string): string | null {
  const actions = Array.isArray(body.actions) ? (body.actions as Action[]) : [];
  return str(actions.find((a) => a?.descriptor === descriptor)?.value) || null;
}

/** Nomor tersamar untuk ditampilkan: enam karakter awal dan dua terakhir tetap. */
function maskPhone(phone: string): string {
  return phone.length <= 7 ? phone : `${phone.slice(0, 6)}${"*".repeat(phone.length - 8)}${phone.slice(-2)}`;
}

/** Jawaban charge Xendit jadi tampilan; melempar ChargeRejectedError bila bidang wajib kosong. */
export function xenditDisplay(method: PaymentMethod, body: Record<string, unknown>): PaymentDisplay {
  const va = VA_CHANNEL[method];
  if (va) {
    const number = action(body, "VIRTUAL_ACCOUNT_NUMBER");
    if (!number) reject("tidak mengembalikan nomor virtual account.", body);
    return { kind: "va", bank: va.bank, number };
  }
  if (method === "ovo") {
    const phone = str((body.channel_properties as Record<string, unknown> | undefined)?.mobile_number);
    return { kind: "wallet", deeplink: null, qrString: null, pushedTo: phone ? maskPhone(phone) : undefined };
  }
  if (method === "dana" || method === "shopeepay") {
    const deeplink = action(body, "DEEPLINK_URL") ?? action(body, "WEB_URL");
    const qrString = action(body, "QR_STRING");
    if (!deeplink && !qrString) reject("tidak mengembalikan tautan e-wallet.", body);
    return { kind: "wallet", deeplink, qrString };
  }
  if (INVOICE_METHOD[method]) {
    const url = str(body.invoice_url);
    if (!url) reject("tidak mengembalikan halaman bayar.", body);
    return { kind: "redirect", url };
  }
  throw new Error(`Metode ${method} tidak dibentuk lewat xenditDisplay`);
}

/** Id permintaan bayar (VA, e-wallet), id invoice (hosted), atau id QR. */
export function xenditTransactionId(method: PaymentMethod, body: Record<string, unknown>): string {
  return str(VA_CHANNEL[method] || EWALLET_CHANNEL[method] ? body.payment_request_id : body.id);
}
