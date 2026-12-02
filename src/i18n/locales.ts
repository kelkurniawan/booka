import type { idMessages } from "../../messages/id";
import type { idVisitorMessages } from "../../messages/id/visitor";

/** Bahasa dashboard merchant. Halaman pengunjung hanya memakai VISITOR_LOCALES. */
export const LOCALES = ["id", "en", "zh", "ja"] as const;
export type Locale = (typeof LOCALES)[number];

export const VISITOR_LOCALES = ["id", "en"] as const;
export type VisitorLocale = (typeof VISITOR_LOCALES)[number];

/** Label pemilih bahasa, selalu ditulis dalam bahasanya sendiri. */
export const LOCALE_LABEL: Record<Locale, string> = {
  id: "Bahasa Indonesia",
  en: "English",
  zh: "中文",
  ja: "日本語",
};

/** Tag BCP 47 untuk `<html lang>` dan Intl; Mandarin memakai aksara sederhana. */
export const LOCALE_TAG: Record<Locale, string> = {
  id: "id",
  en: "en",
  zh: "zh-CN",
  ja: "ja",
};

export function isLocale(v: unknown): v is Locale {
  return (LOCALES as readonly unknown[]).includes(v);
}

export function isVisitorLocale(v: unknown): v is VisitorLocale {
  return (VISITOR_LOCALES as readonly unknown[]).includes(v);
}

// getLocale() dan useLocale() mengembalikan Locale, dan kunci t()/useTranslations() diperiksa
// terhadap katalog Indonesia (messages/id/index.ts untuk merchant, messages/id/visitor.ts untuk pengunjung).
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof idMessages & typeof idVisitorMessages;
  }
}
