import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";

import { getOnboardingState, getTabCounts, hasCourts } from "@/app/dashboard/queries";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { GuideProvider } from "@/components/guide/guide-provider";
import { DemoBar } from "@/app/dashboard/demo/demo-bar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Separator } from "@/components/ui/separator";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { LOCALE_TAG } from "@/i18n/locales";
import { loadMessages, MERCHANT_NAMESPACES } from "@/i18n/messages";
import { requireMerchant } from "@/lib/auth/session";
import { GUIDE_PAGE_KEYS } from "@/lib/guide/guide";

/**
 * Seluruh dashboard bergantung pada sesi merchant, jadi tidak boleh ada
 * satu pun segmennya yang di-prerender atau di-cache statis.
 */
export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // requireMerchant() (lib/auth/session.ts) menangani redirect ke /masuk
  // atau /onboarding -- perilakunya persis sama dengan blok getUser() +
  // query merchants yang dulu ada di sini. Proxy juga menegakkan redirect
  // belum-onboarding untuk /dashboard/* (lihat komentar di proxy.ts), tapi
  // layout tetap memeriksa sendiri agar sidebar tidak pernah dirender tanpa
  // merchant yang valid.
  const [{ user, merchant }, counts, onboarding, showCourts, locale, t] = await Promise.all([
    requireMerchant(),
    getTabCounts(),
    getOnboardingState(),
    hasCourts(),
    getLocale(),
    getTranslations("shell"),
  ]);
  const messages = await loadMessages(locale, MERCHANT_NAMESPACES);
  const actionCount = counts?.action ?? null;

  return (
    // Klien hanya menerima katalog wilayah merchant, bukan seluruh pesan.
    <NextIntlClientProvider messages={messages}>
      {/* <html lang> tidak ikut berganti saat navigasi klien dari halaman pengunjung (mis. setelah
          masuk), jadi wilayah merchant memasang lang sendiri; display: contents tanpa kotak. */}
      <div lang={LOCALE_TAG[locale]} className="contents">
        {/* Gagal muat: semua halaman dianggap sudah dilihat, jadi tidak ada tur otomatis. */}
        <GuideProvider
          toursSeen={onboarding?.toursSeen ?? [...GUIDE_PAGE_KEYS]}
          checklistDismissed={
            onboarding ? onboarding.checklistDismissedAt !== null : true
          }
        >
          <SidebarProvider>
            <AppSidebar
              actionCount={actionCount}
              showCourts={showCourts}
              // Tampilan saja; halaman dan aksi akun demo memeriksa OWNER sendiri lewat admin client.
              showDemoAccounts={merchant.demo_role === "OWNER"}
              merchant={{
                username: merchant.username,
                fullName: merchant.full_name ?? t("defaultName"),
                email: user.email ?? "",
                avatarUrl: merchant.avatar_url,
                tier: merchant.subscription_tier,
              }}
            />
            <SidebarInset>
              {merchant.demo_role === "DEMO" ? <DemoBar sector={merchant.demo_sector} /> : null}
              <header data-print="hidden" className="hidden h-14 shrink-0 items-center md:flex gap-2 border-b px-4">
                <SidebarTrigger className="-ml-1" />
                <Separator orientation="vertical" className="mr-2 h-4" />
                <span className="text-sm font-medium">{t("header.title")}</span>
              </header>
              <div className="flex flex-1 flex-col gap-6 p-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:p-6 md:pb-6 print:p-0">
                {children}
              </div>
            </SidebarInset>
            <MobileNav actionCount={actionCount} />
          </SidebarProvider>
        </GuideProvider>
      </div>
    </NextIntlClientProvider>
  );
}
