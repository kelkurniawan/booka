import { ROUTES } from "@/lib/routes";

// Teks landing ada di katalog `landing` (messages/<locale>/landing.json), dibaca lewat
// src/lib/marketing/landing-text.ts. Di sini hanya data yang bukan teks. Angka dan nama di
// katalog adalah contoh fiktif, bukan data merchant nyata.

export type Faq = { question: string; answer: string };
export type Policy = { title: string; body: string };
export type BizExample = {
  label: string;
  slug: string;
  name: string;
  bio: string;
  cta: string;
  items: { name: string; price: string }[];
};
export type MessageExample = { label: string; when: string; text: string; linkPath: string };

export const EXAMPLE_BOOKING_LINK = ROUTES.bookingStatus("7f3a");

/** Contoh usaha di pemilih langkah 1 beranda, berurutan; teksnya `examples.biz.<slug>`. */
export const BIZ_EXAMPLE_SLUGS = ["riasbysekar", "terasdago", "lensarumah", "studionapas"] as const;

const FORBIDDEN_CHARS = /[\u2014\u2013\u00B7\u2192\u2190]/;

/** Jalur string yang memuat em dash, en dash, `·`, atau panah (larangan DESIGN.md). */
export function findSlopChars(value: unknown, path = "$"): string[] {
  if (typeof value === "string") return FORBIDDEN_CHARS.test(value) ? [path] : [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findSlopChars(item, `${path}[${index}]`));
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) =>
      findSlopChars(item, `${path}.${key}`),
    );
  }
  return [];
}
