import type { PaymentProvider } from "@/types/database";

/** Notifikasi pembayaran pesanan meja, sudah dinormalisasi lintas provider. */
export type OrderWebhook = {
  reference: string;
  paid: boolean;
  amount: number;
  channel: string | null;
  transactionId: string | null;
};

const text = (value: unknown) => (typeof value === "string" ? value : "");

/**
 * null bila bukan pembayaran pesanan meja (referensi tidak berawalan `ord_`),
 * supaya route meneruskannya ke jalur booking.
 *
 * Midtrans (notifikasi): order_id, transaction_status, status_code,
 * gross_amount "93500.00". Xendit (callback invoice): external_id, status
 * PAID atau SETTLED, amount.
 */
export function parseOrderWebhook(provider: PaymentProvider, body: Record<string, unknown>): OrderWebhook | null {
  const reference = text(provider === "MIDTRANS" ? body.order_id : body.external_id);
  if (!reference.startsWith("ord_")) return null;

  if (provider === "MIDTRANS") {
    const status = text(body.transaction_status);
    // status_code ikut ditandatangani, transaction_status tidak: keduanya dicek.
    const settled = status === "settlement" || (status === "capture" && text(body.fraud_status) === "accept");
    return {
      reference,
      paid: settled && text(body.status_code) === "200",
      amount: Number(text(body.gross_amount)),
      channel: text(body.payment_type) || null,
      transactionId: text(body.transaction_id) || null,
    };
  }

  const status = text(body.status);
  return {
    reference,
    paid: status === "PAID" || status === "SETTLED",
    amount: typeof body.amount === "number" ? body.amount : Number.NaN,
    channel: [text(body.payment_method), text(body.payment_channel)].filter(Boolean).join(" ") || null,
    transactionId: text(body.id) || null,
  };
}
