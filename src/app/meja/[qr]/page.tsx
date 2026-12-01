import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BookingPageShell } from "@/components/booking-page/page-shell";
import { loadTableMenu } from "@/lib/orders/guest";

import { MenuView } from "./menu-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pesan dari meja",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function TableMenuPage({ params }: { params: Promise<{ qr: string }> }) {
  const { qr } = await params;
  const menu = await loadTableMenu(qr);
  if (!menu) notFound();
  const { theme, isDemo, ...rest } = menu;

  return (
    <BookingPageShell theme={theme} demo={isDemo} innerClassName="gap-6 pb-32">
      <header className="text-center">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl font-semibold">{menu.merchantName}</h1>
        <p className="text-muted-foreground text-sm">{menu.tableName}</p>
      </header>
      <MenuView qrToken={qr} menu={rest} />
    </BookingPageShell>
  );
}
