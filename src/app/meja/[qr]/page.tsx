import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { BookingPageShell } from "@/components/booking-page/page-shell";
import { LanguageSwitcher } from "@/components/language-switcher";
import { isVisitorLocale } from "@/i18n/locales";
import { loadTableMenu } from "@/lib/orders/guest";

import { MenuView } from "./menu-view";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await getTranslations("table.menu"))("metaTitle"),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function TableMenuPage({ params }: { params: Promise<{ qr: string }> }) {
  const { qr } = await params;
  const menu = await loadTableMenu(qr);
  if (!menu) notFound();
  const { theme, isDemo, ...rest } = menu;
  const locale = await getLocale();

  return (
    <BookingPageShell theme={theme} demo={isDemo} innerClassName="gap-6 pb-32">
      <header className="text-center">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl font-semibold">{menu.merchantName}</h1>
        <p className="text-muted-foreground text-sm">{menu.tableName}</p>
      </header>
      <MenuView qrToken={qr} menu={rest} />
      <div className="text-center">
        <LanguageSwitcher current={isVisitorLocale(locale) ? locale : "id"} />
      </div>
    </BookingPageShell>
  );
}
