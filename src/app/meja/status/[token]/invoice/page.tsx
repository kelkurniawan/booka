import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { DemoRibbon } from "@/components/booking-page/demo-ribbon";
import { printLabels } from "@/components/invoice/labels";
import { PrintToolbar } from "@/components/invoice/print-toolbar";
import { LanguageSwitcher } from "@/components/language-switcher";
import { InvoiceView } from "@/components/orders/invoice-view";
import { isVisitorLocale } from "@/i18n/locales";
import { loadGuestOrder } from "@/lib/orders/guest";
import { ROUTES } from "@/lib/routes";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await getTranslations("table.invoice"))("metaTitle"),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

// Tamu selalu mendapat invoice A4; struk kasir hanya di dashboard merchant.
export default async function GuestInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await loadGuestOrder(token);
  if (!data?.invoice) notFound();
  const raw = await getLocale();
  const locale = isVisitorLocale(raw) ? raw : "id";

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-[480px] flex-col gap-4 bg-white p-4 text-neutral-900 print:p-0">
      {/* Pita demo hanya di layar, tidak ikut tercetak. */}
      <div className="print:hidden">
        <DemoRibbon isDemo={data.isDemo} />
      </div>
      <PrintToolbar backHref={ROUTES.tableOrderStatus(token)} labels={printLabels(locale)} />
      <InvoiceView invoice={data.invoice} order={data.order} payment={data.payment} locale={locale} />
      <div className="text-center print:hidden">
        <LanguageSwitcher current={locale} />
      </div>
    </main>
  );
}
