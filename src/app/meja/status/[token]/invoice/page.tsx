import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { InvoiceView } from "@/components/orders/invoice-view";
import { PrintButton } from "@/components/orders/print-button";
import { Button } from "@/components/ui/button";
import { loadGuestOrder } from "@/lib/orders/guest";
import { ROUTES } from "@/lib/routes";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Invoice",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function GuestInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await loadGuestOrder(token);
  if (!data?.invoice) notFound();

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-[480px] flex-col gap-4 bg-white p-4 text-neutral-900 print:p-0">
      <div className="flex gap-2 print:hidden">
        <PrintButton />
        <Button asChild variant="ghost">
          <Link href={ROUTES.tableOrderStatus(token)}>Kembali</Link>
        </Button>
      </div>
      <InvoiceView invoice={data.invoice} order={data.order} payment={data.payment} />
    </main>
  );
}
