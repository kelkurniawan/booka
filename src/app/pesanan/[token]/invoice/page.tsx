import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DemoRibbon } from "@/components/booking-page/demo-ribbon";
import { InvoiceA4 } from "@/components/invoice/invoice-a4";
import { PrintToolbar } from "@/components/invoice/print-toolbar";
import { Receipt } from "@/components/invoice/receipt";
import { parseInvoiceFormat } from "@/lib/invoice/doc";
import { INVOICE_BOOKING_COLUMNS, loadBookingInvoiceDoc, type InvoiceBookingRow } from "@/lib/invoice/load";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";

// Status bayar berubah lewat webhook; jangan pernah dari cache (lihat /pesanan/[token]).
export const dynamic = "force-dynamic";

// Berisi data pelanggan dan URL bertoken: tidak diindeks, tidak bocor lewat referrer, tanpa pixel.
export const metadata: Metadata = {
  title: "Invoice",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function CustomerInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ format?: string | string[] }>;
}) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  // Pelanggan tidak login: token satu-satunya kunci, lalu semua query difilter merchant_id booking.
  const admin = createAdminClient();
  const { data: booking, error } = await admin
    .from("bookings")
    .select(INVOICE_BOOKING_COLUMNS)
    .eq("access_token", token)
    .maybeSingle<InvoiceBookingRow>();
  if (error) {
    console.error("[invoice-booking] gagal memuat booking", { error });
    throw new Error("Gagal memuat invoice.");
  }
  if (!booking) notFound();

  const [doc, merchant] = await Promise.all([
    loadBookingInvoiceDoc(admin, booking),
    admin.from("merchants").select("is_demo").eq("id", booking.merchant_id).maybeSingle(),
  ]);
  // BK104: dibatalkan sebelum dibayar, tidak ada dokumen.
  if (!doc) notFound();

  const raw = typeof query.format === "string" ? query.format : undefined;
  const format = parseInvoiceFormat(raw);
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-[826px] flex-col gap-4 bg-white p-4 text-neutral-950 print:p-0">
      {/* Pita demo hanya di layar, tidak ikut tercetak. Galat baca: tanpa pita. */}
      <div className="print:hidden">
        <DemoRibbon isDemo={merchant.data?.is_demo ?? false} />
      </div>
      <PrintToolbar
        format={format}
        basePath={ROUTES.bookingInvoice(token)}
        explicit={raw !== undefined}
        backHref={ROUTES.bookingStatus(token)}
      />
      {format === "a4" ? <InvoiceA4 doc={doc} /> : <Receipt doc={doc} width={format === "80" ? 80 : 58} />}
    </main>
  );
}
