import { headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";

import { getMerchantLocale } from "@/lib/auth/session";

import { isMerchantPath, resolveRequestLocale } from "./detect";
import { isLocale, isVisitorLocale, type Locale } from "./locales";
import { loadMessages, MERCHANT_NAMESPACES, VISITOR_NAMESPACES } from "./messages";

/** Bahasa per permintaan dari header yang dipasang src/proxy.ts; tanpa proxy jatuh ke id. */
async function requestLocale(): Promise<Locale> {
  const h = await headers();
  const pathname = h.get("x-pathname") ?? "";
  const visitorLocale = h.get("x-visitor-locale");
  return resolveRequestLocale({
    pathname,
    visitorLocale: isVisitorLocale(visitorLocale) ? visitorLocale : "id",
    merchantLocale: isMerchantPath(pathname) ? await getMerchantLocale() : null,
  });
}

export default getRequestConfig(async ({ locale: explicit }) => {
  // Bahasa eksplisit, misal getTranslations({ locale }), menang dan tidak membaca header.
  const locale = isLocale(explicit) ? explicit : await requestLocale();
  return {
    locale,
    // Sama dengan src/lib/format.ts: semua jam tampil WIB, bukan zona waktu server atau browser.
    timeZone: "Asia/Jakarta",
    // Katalog pengunjung hanya ada dalam id dan en; ikut dimuat untuk keduanya di semua path, supaya
    // getTranslations({ locale }) untuk pelanggan juga jalan dari dashboard dan webhook.
    messages: await loadMessages(
      locale,
      isVisitorLocale(locale) ? [...MERCHANT_NAMESPACES, ...VISITOR_NAMESPACES] : MERCHANT_NAMESPACES,
    ),
  };
});
