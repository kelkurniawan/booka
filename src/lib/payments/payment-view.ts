// Murni (tanpa server-only): memilih kode bayar yang aktif dari baris booking_payments untuk halaman /pesanan.
import type { BookingPayment } from "@/types/database";

import type { PaymentView } from "./booking-payment";
import { isPaymentMethod } from "./methods";
import type { PaymentDisplay } from "./types";

export type PaymentRow = Pick<BookingPayment, "id" | "method" | "status" | "display" | "expires_at" | "amount" | "created_at">;

/** Masa tenggang setelah booking.expires_at (sama dengan SQL). */
export const PAYMENT_GRACE_MS = 5 * 60_000;

/** Baris hasil backfill alur QRIS lama hanya berisi `{ qrString }` tanpa `kind`. */
export function toPaymentDisplay(raw: Record<string, unknown> | null): PaymentDisplay | null {
  if (raw && typeof raw.kind === "string") return raw as PaymentDisplay;
  return typeof raw?.qrString === "string" ? { kind: "qr", qrString: raw.qrString } : null;
}

/** Kode PENDING terbaru yang belum kedaluwarsa; baris pada booking non-PENDING diabaikan. */
export function activePayment(rows: readonly PaymentRow[], bookingStatus: string, nowMs: number): PaymentView | null {
  if (bookingStatus !== "PENDING") return null;
  const candidates = rows
    .filter((r) => r.status === "PENDING" && Date.parse(r.expires_at) > nowMs)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  for (const r of candidates) {
    const display = toPaymentDisplay(r.display);
    if (!display || !isPaymentMethod(r.method)) continue;
    return { paymentId: r.id, method: r.method, status: "PENDING", display, expiresAt: r.expires_at, amount: Number(r.amount) };
  }
  return null;
}

/** Booking PENDING yang lewat expires_at tapi masih dalam tenggang dan punya kode yang bisa terlanjur dibayar. */
export function inPaymentGrace(rows: readonly PaymentRow[], bookingStatus: string, bookingExpiresAt: string, nowMs: number): boolean {
  if (bookingStatus !== "PENDING") return false;
  const lateBy = nowMs - Date.parse(bookingExpiresAt);
  if (lateBy < 0 || lateBy > PAYMENT_GRACE_MS) return false;
  return rows.some((r) => r.status === "PENDING" || r.status === "SUPERSEDED");
}
