import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { DemoRibbon } from "@/components/booking-page/demo-ribbon";
import { InvoiceA4 } from "@/components/invoice/invoice-a4";
import { printLabels } from "@/components/invoice/labels";
import { PrintToolbar } from "@/components/invoice/print-toolbar";
import { isVisitorLocale } from "@/i18n/locales";
import { INVOICE_BOOKING_COLUMNS, loadBookingInvoiceDoc, type InvoiceBookingRow } from "@/lib/invoice/load";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";

// Status bayar berubah lewat webhook; jangan pernah dari cache (lihat /pesanan/[token]).
export const dynamic = "force-dynamic";

// Berisi data pelanggan dan URL bertoken: tidak diindeks, tidak bocor lewat referrer, tanpa pixel.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("invoiceDoc");
  return { title: t("title.invoice"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

// Pelanggan selalu mendapat invoice A4; struk kasir hanya di dashboard merchant.
export default async function CustomerInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Dokumen dalam bahasa halaman pengunjung ini (Review Focus 5), bukan bahasa saat memesan.
  const requested = await getLocale();
  const locale = isVisitorLocale(requested) ? requested : "id";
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
    loadBookingInvoiceDoc(admin, booking, locale),
    admin.from("merchants").select("is_demo").eq("id", booking.merchant_id).maybeSingle(),
  ]);
  // BK104: dibatalkan sebelum dibayar, tidak ada dokumen.
  if (!doc) notFound();

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-[826px] flex-col gap-4 bg-white p-4 text-neutral-950 print:p-0">
      {/* Pita demo hanya di layar, tidak ikut tercetak. Galat baca: tanpa pita. */}
      <div className="print:hidden">
        <DemoRibbon isDemo={merchant.data?.is_demo ?? false} />
      </div>
      <PrintToolbar backHref={ROUTES.bookingStatus(token)} labels={printLabels(locale)} />
      <InvoiceA4 doc={doc} />
    </main>
  );
}
