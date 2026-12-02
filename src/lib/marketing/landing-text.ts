import { EARLY_ACCESS_FREE, PLAN_COMPARISON, STARTER_MONTHLY_TRANSACTIONS, type ComparisonRow } from "@/lib/plans";
import { ROUTES } from "@/lib/routes";
import type { Locale } from "@/i18n/locales";

import { EXAMPLE_BOOKING_LINK, type BizExample, type Faq, type MessageExample, type Policy } from "./content";
import type { Industry } from "./industries";

/** Penerjemah namespace `landing` atau `industries` (useTranslations, getTranslations, createTranslator). */
export type CatalogT = { (key: never, values?: never): string; raw(key: never): unknown };
// Kunci di sini dirakit dari data (slug, indeks), jadi pemeriksaan kunci next-intl dilonggarkan.
type Loose = { (key: string, values?: Record<string, string | number>): string; raw(key: string): unknown };
const loose = (t: CatalogT) => t as unknown as Loose;

/** Ganti `{nama}` di teks yang dibaca lewat t.raw, yang tidak memformat ICU. */
function fill<T>(value: T, args: Record<string, string>): T {
  if (typeof value === "string") return value.replace(/\{(\w+)\}/g, (m, k: string) => args[k] ?? m) as T;
  if (Array.isArray(value)) return value.map((v) => fill(v, args)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, args)])) as T;
  }
  return value;
}

/** Kalimat batas paket `{proStudio}` dan `{studio}`; selama masa awal fiturnya terbuka untuk semua. */
export function availability(t: CatalogT) {
  const l = loose(t);
  const line = (tiers: string) => l(EARLY_ACCESS_FREE ? "availability.early" : "availability.paid", { tiers });
  return { proStudio: line(l("availability.proStudio")), studio: line(l("availability.studio")) };
}

export const landingFaqs = (t: CatalogT) => loose(t).raw("faq.items") as Faq[];
export const policies = (t: CatalogT) => loose(t).raw("policies.items") as Policy[];
export const qrisRows = (t: CatalogT) => loose(t).raw("examples.qris") as { customer: string; amount: string }[];
export const agendaRows = (t: CatalogT) =>
  loose(t).raw("examples.agenda") as { time: string; who: string; status: string }[];

export const bizExample = (t: CatalogT, slug: string): BizExample => ({
  ...(loose(t).raw(`examples.biz.${slug}`) as Omit<BizExample, "slug">),
  slug,
});

export const messageExamples = (t: CatalogT): MessageExample[] =>
  (loose(t).raw("examples.messages") as Omit<MessageExample, "linkPath">[]).map((m) => ({
    ...m,
    linkPath: EXAMPLE_BOOKING_LINK,
  }));

/** Tabel perbandingan: baris dan "tidak termasuk" (null) dari PLAN_COMPARISON, teks dari `pricing.comparison`. */
export function comparisonRows(t: CatalogT): ComparisonRow[] {
  const l = loose(t);
  return PLAN_COMPARISON.map((row, i) => ({
    label: l(`pricing.comparison.${i}.label`),
    values: Object.fromEntries(
      Object.entries(row.values).map(([tier, v]) => [
        tier,
        v === null ? null : l(`pricing.comparison.${i}.${tier}`, { n: STARTER_MONTHLY_TRANSACTIONS }),
      ]),
    ) as ComparisonRow["values"],
  }));
}

export type IndustryText = {
  slug: Industry["slug"];
  name: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  intro: string;
  example: BizExample;
  paymentFit: { title: string; body: string };
  points: { title: string; body: string }[];
  faqs: Faq[];
};

/** Teks halaman /untuk/<slug>: FAQ milik jenis usaha itu dulu, lalu FAQ bersama. */
export function industryText(landing: CatalogT, industries: CatalogT, industry: Industry): IndustryText {
  const l = loose(industries);
  const own = fill(l.raw(industry.slug), availability(landing)) as Omit<IndustryText, "slug" | "example">;
  return {
    ...own,
    slug: industry.slug,
    example: bizExample(landing, industry.example),
    faqs: [...own.faqs, ...industry.sharedFaqs.map((k) => l.raw(`sharedFaqs.${k}`) as Faq)],
  };
}

/** Beranda bahasa itu: `/` atau `/en`. */
export const landingHome = (locale: Locale) => (locale === "en" ? ROUTES.landingEn : ROUTES.home);

/** Halaman per jenis usaha dalam bahasa itu. */
export const industryPath = (locale: Locale, slug: string) =>
  locale === "en" ? ROUTES.industryEn(slug) : ROUTES.industry(slug);

/** Versi English dari path landing Indonesia (`/` atau `/untuk/<slug>`). */
export const englishPath = (idPath: string) => (idPath === ROUTES.home ? ROUTES.landingEn : `${ROUTES.landingEn}${idPath}`);

/** Canonical dan hreflang landing; `x-default` ke English (pengunjung luar Indonesia). */
export function landingAlternates(locale: Locale, idPath: string) {
  const en = englishPath(idPath);
  return { canonical: locale === "en" ? en : idPath, languages: { id: idPath, en, "x-default": en } };
}

/** `openGraph.locale`: halaman yang mengisi openGraph sendiri menimpa milik root layout. */
export const ogLocale = (locale: Locale) => (locale === "en" ? "en_US" : "id_ID");
