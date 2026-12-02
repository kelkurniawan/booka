import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import { BizExampleCard } from "@/components/landing/biz-example-card";
import { ClaimSection } from "@/components/landing/claim-section";
import { FaqList } from "@/components/landing/faq-list";
import { JsonLd } from "@/components/landing/json-ld";
import { Masthead } from "@/components/landing/masthead";
import { SiteFooter } from "@/components/landing/site-footer";
import { contactLinks } from "@/lib/marketing/contact";
import { INDUSTRIES, industryBySlug } from "@/lib/marketing/industries";
import { faqJsonLd } from "@/lib/marketing/json-ld";
import { industryText, landingAlternates, ogLocale } from "@/lib/marketing/landing-text";
import { ROUTES } from "@/lib/routes";
import { siteHost } from "@/lib/site";

export const dynamicParams = false;

type Props = { params: Promise<{ slug: string }> };

/** Teks jenis usaha dalam bahasa permintaan; /en/untuk/<slug> memakai modul ini juga. */
async function load(slug: string) {
  const industry = industryBySlug(slug);
  if (!industry) return null;
  const [landing, industries, locale] = await Promise.all([
    getTranslations("landing"),
    getTranslations("industries"),
    getLocale(),
  ]);
  return { text: industryText(landing, industries, industry), landing, locale };
}

export function generateStaticParams() {
  return INDUSTRIES.map((i) => ({ slug: i.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const loaded = await load((await params).slug);
  if (!loaded) return {};
  const { text, locale } = loaded;
  const alternates = landingAlternates(locale, ROUTES.industry(text.slug));
  return {
    title: { absolute: text.metaTitle },
    description: text.metaDescription,
    alternates,
    openGraph: { title: text.metaTitle, description: text.metaDescription, url: alternates.canonical, locale: ogLocale(locale) },
  };
}

export default async function IndustryPage({ params }: Props) {
  const loaded = await load((await params).slug);
  if (!loaded) notFound();
  const { text: industry, landing } = loaded;
  const host = siteHost();

  return (
    <>
      <JsonLd data={faqJsonLd(industry.faqs)} />
      <Masthead idPath={ROUTES.industry(industry.slug)} />
      <main>
        <section aria-labelledby="industri-h" className="wrap" style={{ paddingTop: "var(--space-2xl)", paddingBottom: "var(--space-3xl)", display: "flex", flexWrap: "wrap", gap: "var(--space-2xl) var(--space-3xl)", alignItems: "center" }}>
          <div style={{ flex: "1 1 380px", minWidth: 0, display: "flex", flexDirection: "column", gap: "var(--space-lg)", alignItems: "flex-start" }}>
            <h1 id="industri-h" style={{ maxWidth: "16ch", fontSize: "var(--text-display)", lineHeight: 1.02 }}>{industry.h1}</h1>
            <p style={{ margin: 0, maxWidth: "40ch", fontSize: "var(--text-lead)", color: "var(--color-ink-2)" }}>{industry.intro}</p>
            <a href="#klaim" className="btn btn--ink btn--wrap">{landing("hero.claim", { host })}</a>
          </div>
          <div className="desk" style={{ flex: "1 1 360px", minWidth: 0, borderRadius: 16, padding: "clamp(24px, 4vw, 48px)", display: "flex", justifyContent: "center" }}>
            <BizExampleCard example={industry.example} host={host} />
          </div>
        </section>

        <section aria-labelledby="bayar-h" className="wrap" style={{ paddingBottom: "var(--space-3xl)", display: "flex", flexDirection: "column", gap: "var(--space-md)" }}>
          <h2 id="bayar-h" style={{ maxWidth: "24ch", fontSize: "var(--text-section)", lineHeight: 1.04 }}>{industry.paymentFit.title}</h2>
          <p style={{ margin: 0, maxWidth: "60ch", color: "var(--color-ink-2)" }}>{industry.paymentFit.body}</p>
        </section>

        <section aria-label={landing("industry.pointsLabel")} className="wrap" style={{ paddingBottom: "var(--space-3xl)" }}>
          <ul className="ruled-list">
            {industry.points.map((p) => (
              <li key={p.title}>
                <h3>{p.title}</h3>
                <p>{p.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <FaqList faqs={industry.faqs} headingId="tanya-h" heading={landing("faq.heading")} />
        <ClaimSection host={host} />
      </main>
      <SiteFooter contact={contactLinks()} />
    </>
  );
}
