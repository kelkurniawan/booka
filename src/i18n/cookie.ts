import type { VisitorLocale } from "./locales";

/** Cookie pilihan bahasa pengunjung; dibaca src/proxy.ts. */
export const LOCALE_COOKIE = "NEXT_LOCALE";

/**
 * Nilai document.cookie untuk pilihan bahasa, berlaku setahun. Tanpa Domain, jadi cookie milik host
 * yang sedang dibuka (domain sendiri merchant punya pilihannya sendiri). Secure bila halaman https.
 */
export function localeCookie(locale: VisitorLocale, secure: boolean): string {
  return `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${secure ? "; Secure" : ""}`;
}
