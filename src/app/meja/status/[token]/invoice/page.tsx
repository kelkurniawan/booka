import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DemoRibbon } from "@/components/booking-page/demo-ribbon";
import { PrintToolbar } from "@/components/invoice/print-toolbar";
import { Receipt } from "@/components/invoice/receipt";
import { InvoiceView } from "@/components/orders/invoice-view";
import { orderReceiptDoc, parseInvoiceFormat } from "@/lib/invoice/doc";
import { loadGuestOrder } from "@/lib/orders/guest";
import { ROUTES } from "@/lib/routes";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Invoice",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function GuestInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ format?: string | string[] }>;
}) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const data = await loadGuestOrder(token);
  if (!data?.invoice) notFound();
  const raw = typeof query.format === "string" ? query.format : undefined;
  const format = parseInvoiceFormat(raw);

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-[480px] flex-col gap-4 bg-white p-4 text-neutral-900 print:p-0">
      {/* Pita demo hanya di layar, tidak ikut tercetak. */}
      <div className="print:hidden">
        <DemoRibbon isDemo={data.isDemo} />
      </div>
      <PrintToolbar
        format={format}
        basePath={ROUTES.tableOrderInvoice(token)}
        explicit={raw !== undefined}
        backHref={ROUTES.tableOrderStatus(token)}
      />
      {format === "a4" ? (
        <InvoiceView invoice={data.invoice} order={data.order} payment={data.payment} />
      ) : (
        <Receipt doc={orderReceiptDoc({ invoice: data.invoice, order: data.order, payment: data.payment })} width={format === "80" ? 80 : 58} />
      )}
    </main>
  );
}
