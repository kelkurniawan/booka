import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";

import { InvoiceA4 } from "@/components/invoice/invoice-a4";
import { PrintToolbar } from "@/components/invoice/print-toolbar";
import { Receipt } from "@/components/invoice/receipt";
import { requireMerchant } from "@/lib/auth/session";
import { parseInvoiceFormat } from "@/lib/invoice/doc";
import { INVOICE_BOOKING_COLUMNS, loadBookingInvoiceDoc, type InvoiceBookingRow } from "@/lib/invoice/load";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Invoice booking" };

export default async function BookingInvoicePage({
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

  const { data: booking, error } = await supabase
    .from("bookings")
    .select(INVOICE_BOOKING_COLUMNS)
    .eq("id", id)
    .eq("merchant_id", user.id)
    .maybeSingle<InvoiceBookingRow>();
  if (error) {
    console.error("[invoice-booking] gagal memuat booking", { error });
    throw new Error("Gagal memuat invoice.");
  }
  // BK103: bukan milik merchant ini atau tidak ada.
  if (!booking) notFound();

  const doc = await loadBookingInvoiceDoc(supabase, booking);
  // BK104: dibatalkan sebelum dibayar, tidak ada dokumen.
  if (!doc) notFound();

  const raw = typeof query.format === "string" ? query.format : undefined;
  const format = parseInvoiceFormat(raw);
  return (
    <div className="flex w-full max-w-[794px] flex-col gap-4">
      <PrintToolbar
        format={format}
        basePath={ROUTES.bookingInvoiceDashboard(id)}
        explicit={raw !== undefined}
        backHref={`${ROUTES.bookings}?b=${id}`}
      />
      {format === "a4" ? <InvoiceA4 doc={doc} /> : <Receipt doc={doc} width={format === "80" ? 80 : 58} />}
    </div>
  );
}
