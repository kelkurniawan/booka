import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";

import { loadMessages, MERCHANT_NAMESPACES } from "@/i18n/messages";

/** Onboarding termasuk wilayah merchant: klien menerima katalog yang sama dengan dashboard. */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const messages = await loadMessages(await getLocale(), MERCHANT_NAMESPACES);
  return <NextIntlClientProvider messages={messages}>{children}</NextIntlClientProvider>;
}
