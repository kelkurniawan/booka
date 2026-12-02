import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { BookingPageShell } from "@/components/booking-page/page-shell";
import { LanguageSwitcher } from "@/components/language-switcher";
import { isVisitorLocale } from "@/i18n/locales";
import { loadGuestOrder } from "@/lib/orders/guest";

import { StatusView } from "./status-view";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await getTranslations("table.status"))("metaTitle"),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function OrderStatusPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await loadGuestOrder(token);
  if (!data) notFound();
  const t = await getTranslations("table.status");
  const locale = await getLocale();

  return (
    <BookingPageShell theme={data.theme} demo={data.isDemo} innerClassName="gap-6">
      <header className="text-center">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl font-semibold">{data.merchantName}</h1>
        <p className="text-muted-foreground text-sm">
          {t("orderLine", { table: data.order.table_label, code: data.order.code })}
        </p>
      </header>
      <StatusView
        token={token}
        order={data.order}
        canPayCashier={data.canPayCashier}
        canPayOnline={data.canPayOnline}
        menuQr={data.menuQr}
      />
      <div className="text-center">
        <LanguageSwitcher current={isVisitorLocale(locale) ? locale : "id"} />
      </div>
    </BookingPageShell>
  );
}
