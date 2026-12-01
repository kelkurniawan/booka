import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BookingPageShell } from "@/components/booking-page/page-shell";
import { loadGuestOrder } from "@/lib/orders/guest";

import { StatusView } from "./status-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Status pesanan",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function OrderStatusPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await loadGuestOrder(token);
  if (!data) notFound();

  return (
    <BookingPageShell theme={data.theme} demo={data.isDemo} innerClassName="gap-6">
      <header className="text-center">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl font-semibold">{data.merchantName}</h1>
        <p className="text-muted-foreground text-sm">
          {data.order.table_label} · Pesanan {data.order.code}
        </p>
      </header>
      <StatusView
        token={token}
        order={data.order}
        canPayCashier={data.canPayCashier}
        canPayOnline={data.canPayOnline}
        menuQr={data.menuQr}
      />
    </BookingPageShell>
  );
}
