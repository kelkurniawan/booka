import "server-only";

import { getMidtransBaseUrl } from "./midtrans";
import { getXenditBaseUrl } from "./xendit";

/**
 * Status pembayaran menurut API gateway, bukan menurut isi notifikasi.
 * Notifikasi webhook hanya pemicu: Midtrans tidak menandatangani
 * `transaction_status`, Xendit tidak menandatangani apa pun (M1, M2 di
 * docs/superpowers/security/2026-12-01-code-review.md).
 */
export type VerifiedPayment = { status: "PAID" | "PENDING" | "FAILED"; amount: number; reference: string };

/**
 * BK107: gateway tidak bisa ditanya (jaringan, timeout, 5xx, kunci ditolak).
 * Webhook membalas 503 supaya gateway mengirim ulang; tidak pernah dianggap lunas.
 */
export class PaymentUnverifiableError extends Error {
  readonly code = "BK107";
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PaymentUnverifiableError";
  }
}

const TIMEOUT_MS = 8000;
// Id dari body notifikasi masuk ke path URL: tolak apa pun selain karakter id biasa.
const SAFE_ID = /^[\w-]+$/;
const FAILED: VerifiedPayment = { status: "FAILED", amount: 0, reference: "" };

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** GET ber-Basic auth (kunci sebagai username). null bila 404: transaksi memang tidak ada. */
async function getJson(url: string, secretKey: string, fetchImpl: typeof fetch) {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: "application/json", Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (cause) {
    throw new PaymentUnverifiableError("API gateway tidak terjangkau", { cause });
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new PaymentUnverifiableError(`API gateway membalas HTTP ${response.status}`);
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch (cause) {
    throw new PaymentUnverifiableError("Jawaban API gateway bukan JSON", { cause });
  }
}

/**
 * Midtrans Core API "Get Transaction Status": GET /v2/{order_id}/status.
 * PAID hanya bila status_code "200" dan settlement, atau capture dengan
 * fraud_status accept. gross_amount berbentuk "100000.00".
 */
export async function verifyMidtransPayment(
  orderId: string,
  serverKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedPayment> {
  if (!SAFE_ID.test(orderId)) return FAILED;
  // shortcut: lingkungan dibaca dari prefiks kunci (SB- = sandbox), sama dengan Task 3; kunci sandbox tanpa SB- akan ditanyakan ke produksi dan berakhir BK107.
  const baseUrl = getMidtransBaseUrl(serverKey.startsWith("SB-") ? "SANDBOX" : "PRODUCTION");
  const body = await getJson(`${baseUrl}/${orderId}/status`, serverKey, fetchImpl);

  const code = text(body?.status_code);
  // Midtrans bisa membalas HTTP 200 dengan kode galat di body; kunci ditolak (401) juga bukan jawaban soal pembayaran.
  if (code.startsWith("5") || code === "401") throw new PaymentUnverifiableError(`API Midtrans membalas status_code ${code}`);
  if (!body || code === "404") return FAILED;

  const status = text(body.transaction_status);
  const fraud = text(body.fraud_status);
  const paid = code === "200" && (status === "settlement" || (status === "capture" && fraud === "accept"));
  return {
    status: paid ? "PAID" : status === "pending" || fraud === "challenge" ? "PENDING" : "FAILED",
    amount: Math.round(Number(text(body.gross_amount))),
    reference: text(body.order_id),
  };
}

/**
 * Xendit, host sama untuk test dan live (lingkungan mengikuti kunci):
 *  - qr: GET /qr_codes/{qr_id}/payments (QR Codes API 2022-07-31), PAID bila
 *    ada pembayaran SUCCEEDED; reference = reference_id pembayaran itu.
 *  - invoice: GET /v2/invoices/{id}, PAID bila PAID atau SETTLED; reference = external_id.
 */
export async function verifyXenditPayment(
  ref: { kind: "qr" | "invoice"; id: string },
  secretKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedPayment> {
  if (!SAFE_ID.test(ref.id)) return FAILED;
  const baseUrl = getXenditBaseUrl("PRODUCTION");

  if (ref.kind === "qr") {
    const body = await getJson(`${baseUrl}/qr_codes/${ref.id}/payments`, secretKey, fetchImpl);
    if (!body) return FAILED;
    const payments = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
    const paid = payments.find((payment) => payment?.status === "SUCCEEDED");
    if (!paid) return { status: "PENDING", amount: 0, reference: text(payments[0]?.reference_id) };
    return { status: "PAID", amount: Number(paid.amount), reference: text(paid.reference_id) };
  }

  const invoice = await getJson(`${baseUrl}/v2/invoices/${ref.id}`, secretKey, fetchImpl);
  if (!invoice) return FAILED;
  const status = text(invoice.status);
  return {
    status: status === "PAID" || status === "SETTLED" ? "PAID" : status === "PENDING" ? "PENDING" : "FAILED",
    amount: Number(invoice.amount),
    reference: text(invoice.external_id),
  };
}
