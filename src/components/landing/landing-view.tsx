import { useTranslations } from "next-intl";

import type { ContactLink } from "@/lib/marketing/contact";
import { landingFaqs } from "@/lib/marketing/landing-text";
import { ROUTES } from "@/lib/routes";

import { ClaimSection } from "./claim-section";
import { FaqList } from "./faq-list";
import { Hero } from "./hero";
import { Masthead } from "./masthead";
import { Policies } from "./policies";
import { Pricing } from "./pricing";
import { SiteFooter } from "./site-footer";
import { Workflow } from "./workflow";

/** Seluruh halaman depan (`/` dan `/en`): masthead, bagian-bagian, kaki halaman. Server Component. */
export function LandingView({ host, contact }: { host: string; contact: ContactLink[] }) {
  const t = useTranslations("landing");
  return (
    <>
      <Masthead idPath={ROUTES.home} />
      <main>
        <Hero host={host} />
        <Workflow host={host} />
        <Pricing />
        <FaqList faqs={landingFaqs(t)} headingId="tanya-h" heading={t("faq.heading")} />
        <Policies />
        <ClaimSection host={host} />
      </main>
      <SiteFooter contact={contact} />
    </>
  );
}
