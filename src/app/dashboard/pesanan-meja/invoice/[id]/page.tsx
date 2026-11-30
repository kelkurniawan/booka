import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { InvoiceView } from "@/components/orders/invoice-view";
import { PrintButton } from "@/components/orders/print-button";
import { Button } from "@/components/ui/button";
import { requireMerchant } from "@/lib/auth/session";
import { ORDER_COLUMNS, type OrderWithDetails } from "@/lib/orders/load";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Invoice" };

export default async function MerchantInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const { user } = await requireMerchant();
  const supabase = await createClient();

  const { data: invoice, error } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", id)
    .eq("merchant_id", user.id)
    .maybeSingle();
  if (error) throw new Error("Gagal memuat invoice.");
  // Invoice booking punya halamannya sendiri; di sini hanya invoice pesanan meja.
  if (!invoice?.order_id) notFound();

  const [order, items, payment] = await Promise.all([
    supabase.from("orders").select(ORDER_COLUMNS).eq("id", invoice.order_id).eq("merchant_id", user.id).single(),
    supabase
      .from("order_items")
      .select("*")
      .eq("order_id", invoice.order_id)
      .eq("merchant_id", user.id)
      .order("position"),
    invoice.payment_id
      ? supabase.from("order_payments").select("*").eq("id", invoice.payment_id).eq("merchant_id", user.id).maybeSingle()
      : null,
  ]);
  if (order.error || items.error || payment?.error) throw new Error("Gagal memuat rincian invoice.");

  const details: OrderWithDetails = { ...order.data, items: items.data, invoiceId: invoice.id, hasDuplicate: false };

  return (
    <div className="flex w-full max-w-[480px] flex-col gap-4">
      <div className="flex gap-2 print:hidden">
        <PrintButton />
        <Button asChild variant="ghost">
          <Link href={`${ROUTES.tableOrders}?tab=invoice`}>Kembali</Link>
        </Button>
      </div>
      <InvoiceView invoice={invoice} order={details} payment={payment?.data ?? null} />
    </div>
  );
}
