export type CancelCategory =
  | "PAYMENT_EXPIRED"
  | "CUSTOMER"
  | "MERCHANT"
  | "REQUEST_REJECTED"
  | "REQUEST_EXPIRED"
  | "OTHER";

export const CANCEL_LABEL: Record<CancelCategory, string> = {
  PAYMENT_EXPIRED: "DP tidak dibayar tepat waktu",
  CUSTOMER: "Dibatalkan pelanggan",
  MERCHANT: "Dibatalkan Anda",
  REQUEST_REJECTED: "Permintaan ditolak",
  REQUEST_EXPIRED: "Permintaan kedaluwarsa",
  OTHER: "Lainnya",
};

// Cermin public.analytics_cancel_category (SQL); ubah keduanya bersama.
const MAP: Record<string, CancelCategory> = {
  PAYMENT_EXPIRED: "PAYMENT_EXPIRED",
  "DP tidak dibayar dalam batas waktu": "PAYMENT_EXPIRED",
  CUSTOMER: "CUSTOMER",
  "Dibatalkan pelanggan": "CUSTOMER",
  MERCHANT: "MERCHANT",
  "Dibatalkan oleh merchant": "MERCHANT",
  "Permintaan ditolak merchant": "REQUEST_REJECTED",
  "Permintaan tidak dijawab dalam batas waktu": "REQUEST_EXPIRED",
};

export function cancelCategory(reason: string | null): CancelCategory {
  return (reason !== null && Object.hasOwn(MAP, reason) && MAP[reason]) || "OTHER";
}
