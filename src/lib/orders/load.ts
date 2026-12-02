import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, Order, OrderItem } from "@/types/database";

// locale: bahasa notifikasi tamu, belum di-SELECT ORDER_COLUMNS.
export type OrderWithDetails = Omit<Order, "access_token" | "idempotency_key" | "locale"> & {
  items: OrderItem[];
  invoiceId: string | null;
  /** Ada uang masuk untuk pesanan yang sudah lunas atau batal. */
  hasDuplicate: boolean;
};

export const ORDER_COLUMNS =
  "id, merchant_id, table_id, table_label, code, customer_name, note, status, payment_method, payment_state, subtotal, tax_name, tax_rate, tax_inclusive, tax_amount, total, expires_at, paid_at, cancelled_at, cancel_reason, created_at, updated_at" as const;

const WITH_DETAILS = `${ORDER_COLUMNS}, order_items(*), invoices(id), order_payments(status)` as const;

type Row = Omit<OrderWithDetails, "items" | "invoiceId" | "hasDuplicate"> & {
  order_items: OrderItem[];
  invoices: { id: string }[] | { id: string } | null;
  order_payments: { status: string }[];
};

function shape({ order_items, invoices, order_payments, ...order }: Row): OrderWithDetails {
  const invoice = Array.isArray(invoices) ? invoices[0] : invoices;
  return {
    ...order,
    items: [...order_items].sort((a, b) => a.position - b.position),
    invoiceId: invoice?.id ?? null,
    hasDuplicate: order_payments.some((p) => p.status === "DUPLICATE"),
  };
}

/**
 * Antrean terbuka dan riwayat terbaru. `merchantId` selalu difilter: aman
 * dipakai klien bersesi maupun admin. Melempar bila query gagal, supaya
 * gangguan tidak terlihat seperti "tidak ada pesanan".
 */
export async function loadBoard(client: SupabaseClient<Database>, merchantId: string) {
  const base = () => client.from("orders").select(WITH_DETAILS).eq("merchant_id", merchantId);
  const [open, history] = await Promise.all([
    base().in("status", ["PLACED", "PREPARING", "READY"]).order("created_at").limit(200),
    base().in("status", ["COMPLETED", "CANCELLED"]).order("created_at", { ascending: false }).limit(30),
  ]);
  if (open.error) throw open.error;
  if (history.error) throw history.error;
  return {
    open: (open.data as unknown as Row[]).map(shape),
    history: (history.data as unknown as Row[]).map(shape),
  };
}
