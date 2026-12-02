import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";

import { LOCALE_TAG } from "@/i18n/locales";
import { loadMessages, MERCHANT_NAMESPACES } from "@/i18n/messages";

/** Onboarding termasuk wilayah merchant: klien menerima katalog yang sama dengan dashboard. */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = await loadMessages(locale, MERCHANT_NAMESPACES);
  return (
    <NextIntlClientProvider messages={messages}>
      {/* lang sendiri karena <html lang> tidak berganti saat navigasi klien dari /daftar atau /masuk. */}
      <div lang={LOCALE_TAG[locale]} className="contents">
        {children}
      </div>
    </NextIntlClientProvider>
  );
}
