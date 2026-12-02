import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";

import { JsonLd } from "@/components/landing/json-ld";
import { LandingView } from "@/components/landing/landing-view";
import { contactLinks } from "@/lib/marketing/contact";
import { landingJsonLd } from "@/lib/marketing/json-ld";
import { landingAlternates, landingFaqs, ogLocale } from "@/lib/marketing/landing-text";
import { EARLY_ACCESS_FREE, PLANS, STARTER_MONTHLY_TRANSACTIONS } from "@/lib/plans";
import { ROUTES } from "@/lib/routes";
import { siteHost, siteUrl } from "@/lib/site";

/** Dipakai juga oleh /en (en/page.tsx); bahasa dari path lewat src/i18n/request.ts. */
export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations("landing.meta"), getLocale()]);
  const title = t("title");
  const description = t("description", {
    offer: EARLY_ACCESS_FREE ? t("offerEarly") : t("offerPaid", { n: STARTER_MONTHLY_TRANSACTIONS }),
  });
  const alternates = landingAlternates(locale, ROUTES.home);
  return {
    title: { absolute: title },
    description,
    alternates,
    openGraph: { title, description, url: alternates.canonical, locale: ogLocale(locale) },
    twitter: { card: "summary_large_image" },
  };
}

export default async function LandingPage() {
  const [t, locale] = await Promise.all([getTranslations("landing"), getLocale()]);
  const contact = contactLinks();
  return (
    <>
      <JsonLd
        data={landingJsonLd({ siteUrl: siteUrl(), plans: PLANS, faqs: landingFaqs(t), contact, locale })}
      />
      <LandingView host={siteHost()} contact={contact} />
    </>
  );
}
