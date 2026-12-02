import type { useTranslations } from "next-intl";

import type { BusinessCategoryEntry, BusinessType, ServiceTemplate } from "@/lib/business/catalog";

/** Penerjemah namespace `onboarding`: dari getTranslations (server), useTranslations (klien), atau createTranslator (tes). */
export type OnboardingT = ReturnType<typeof useTranslations<"onboarding">>;

/** Slug katalog usaha (kebab-case) menjadi kunci katalog pesan (camelCase). */
export const catalogKey = (slug: string) => slug.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

/** Kunci dinamis: tipe t() hanya mengenal kunci literal, jadi dilonggarkan di satu tempat ini. */
type LooseT = ((key: string, values?: Record<string, string | number>) => string) & { has: (key: string) => boolean };
export const loose = (t: OnboardingT) => t as unknown as LooseT;

/** Teks katalog usaha dari katalog pesan. Kunci hilang: lempar di dev/tes, jatuh ke teks katalog TypeScript hanya di produksi. */
function lookup(t: OnboardingT, key: string, fallback: string): string {
  const l = loose(t);
  if (l.has(key)) return l(key);
  if (process.env.NODE_ENV !== "production") throw new Error(`Kunci katalog onboarding hilang: ${key}`);
  return fallback;
}

export const categoryLabel = (t: OnboardingT, entry: BusinessCategoryEntry) =>
  lookup(t, `catalog.categories.${entry.id}`, entry.label);

export const typeLabel = (t: OnboardingT, type: BusinessType) =>
  lookup(t, `catalog.types.${catalogKey(type.slug)}`, type.label);

/** `index` = urutan template di katalog (mulai 0); kunci katalog pesannya mulai dari 1. */
export const templateName = (t: OnboardingT, typeSlug: string, index: number, template: ServiceTemplate) =>
  lookup(t, `catalog.templates.${catalogKey(typeSlug)}.${index + 1}`, template.name);

const HINT = /^(Harga per jam\. )?Umumnya (.+)$/;

/** Teks bantu harga template, misal "Umumnya Rp 40.000-80.000"; bentuk yang tak dikenal tampil apa adanya. */
export function priceHintText(t: OnboardingT, hint: string): string {
  const match = HINT.exec(hint);
  if (!match) return hint;
  return loose(t)(match[1] ? "catalog.priceHint.perHour" : "catalog.priceHint.typical", { range: match[2] });
}
