import type { OrderPaymentMethod, OrderPaymentState, OrderStatus } from "@/types/database";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PLACED: "Dipesan",
  PREPARING: "Diproses",
  READY: "Siap",
  COMPLETED: "Selesai",
  CANCELLED: "Dibatalkan",
};

export const CASHIER_CHANNELS = [
  { value: "TUNAI", label: "Tunai" },
  { value: "KARTU", label: "Kartu" },
  { value: "QRIS_KASIR", label: "QRIS kasir" },
  { value: "TRANSFER", label: "Transfer" },
  { value: "LAINNYA", label: "Lainnya" },
] as const;

export function channelLabel(channel: string | null): string {
  if (!channel) return "-";
  return CASHIER_CHANNELS.find((c) => c.value === channel)?.label ?? channel.replaceAll("_", " ").toUpperCase();
}

type StatusInput = { status: OrderStatus; payment_state: OrderPaymentState; payment_method: OrderPaymentMethod };

/**
 * Langkah maju berikutnya yang akan diterima set_order_status, atau null.
 * Cermin aturan BK096/BK097 di SQL.
 */
export function nextStatus(order: StatusInput): OrderStatus | null {
  const paid = order.payment_state === "PAID";
  if (order.status === "PLACED") return paid || order.payment_method === "CASHIER" ? "PREPARING" : null;
  if (order.status === "PREPARING") return "READY";
  if (order.status === "READY") return paid ? "COMPLETED" : null;
  return null;
}

export const NEXT_ACTION_LABEL: Partial<Record<OrderStatus, string>> = {
  PREPARING: "Proses",
  READY: "Tandai siap",
  COMPLETED: "Selesai",
};

/** Pesanan online yang belum dibayar belum masuk antrean dapur. */
export function isAwaitingPayment(order: StatusInput): boolean {
  return order.status === "PLACED" && order.payment_state === "UNPAID" && order.payment_method === "ONLINE";
}
