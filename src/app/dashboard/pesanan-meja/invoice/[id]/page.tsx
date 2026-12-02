import { getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";

import type { PrintToolbarLabels } from "@/components/invoice/labels";
import { PrintToolbar } from "@/components/invoice/print-toolbar";
import { Receipt } from "@/components/invoice/receipt";
import { InvoiceView } from "@/components/orders/invoice-view";
import { requireMerchant } from "@/lib/auth/session";
import { orderReceiptDoc, parseInvoiceFormat } from "@/lib/invoice/doc";
import { ORDER_COLUMNS, type OrderWithDetails } from "@/lib/orders/load";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("tableOrders"))("invoicePageTitle") };
}

export default async function MerchantInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ format?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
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
    supabase.from("orders").select(`${ORDER_COLUMNS}, locale`).eq("id", invoice.order_id).eq("merchant_id", user.id).single(),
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

  // Dokumen untuk tamu: bahasa pesanan, bukan bahasa dashboard (bisa zh/ja).
  const { locale: orderLocale, ...orderRow } = order.data;
  const documentLocale = orderLocale === "en" ? "en" : "id";
  const details: OrderWithDetails = { ...orderRow, items: items.data, invoiceId: invoice.id, hasDuplicate: false };
  const raw = typeof query.format === "string" ? query.format : undefined;
  const format = parseInvoiceFormat(raw);
  // Bilah cetak mengikuti bahasa dashboard; dokumen A4 mengikuti bahasa pesanan (dilihat pelanggan).
  const t = await getTranslations("bookings");
  const labels: PrintToolbarLabels = {
    a4: t("invoice.a4"),
    "80": t("invoice.receipt80"),
    "58": t("invoice.receipt58"),
    formatGroup: t("invoice.formatGroup"),
    back: t("invoice.back"),
    print: t("invoice.print"),
    pdf: t("invoice.pdf"),
  };

  return (
    <div className="flex w-full max-w-[480px] flex-col gap-4">
      <PrintToolbar
        format={format}
        basePath={`${ROUTES.tableOrders}/invoice/${id}`}
        explicit={raw !== undefined}
        backHref={`${ROUTES.tableOrders}?tab=invoice`}
        labels={labels}
      />
      {format === "a4" ? (
        <InvoiceView invoice={invoice} order={details} payment={payment?.data ?? null} locale={documentLocale} />
      ) : (
        <Receipt
          doc={orderReceiptDoc({ invoice, order: details, payment: payment?.data ?? null })}
          width={format === "80" ? 80 : 58}
        />
      )}
    </div>
  );
}
