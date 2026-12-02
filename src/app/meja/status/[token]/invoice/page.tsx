import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DemoRibbon } from "@/components/booking-page/demo-ribbon";
import { PrintToolbar } from "@/components/invoice/print-toolbar";
import { InvoiceView } from "@/components/orders/invoice-view";
import { loadGuestOrder } from "@/lib/orders/guest";
import { ROUTES } from "@/lib/routes";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Invoice",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

// Tamu selalu mendapat invoice A4; struk kasir hanya di dashboard merchant.
export default async function GuestInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await loadGuestOrder(token);
  if (!data?.invoice) notFound();

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-[480px] flex-col gap-4 bg-white p-4 text-neutral-900 print:p-0">
      {/* Pita demo hanya di layar, tidak ikut tercetak. */}
      <div className="print:hidden">
        <DemoRibbon isDemo={data.isDemo} />
      </div>
      <PrintToolbar backHref={ROUTES.tableOrderStatus(token)} />
      <InvoiceView invoice={data.invoice} order={data.order} payment={data.payment} />
    </main>
  );
}
