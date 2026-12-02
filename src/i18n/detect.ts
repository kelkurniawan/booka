import { industryBySlug } from "@/lib/marketing/industries";
import { isProtectedPath } from "@/lib/routes";

import { LOCALE_COOKIE } from "./cookie";
import { isVisitorLocale, type Locale, type VisitorLocale } from "./locales";

// Perayap mesin pencari dan pratinjau tautan (WhatsApp, Telegram, Facebook, X) selalu melihat versi
// Indonesia, supaya yang terindeks dan yang tampil di pratinjau tidak bergantung lokasi perayapnya.
const BOT_USER_AGENT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp/i;

/**
 * Bahasa pengunjung: bot -> id, lalu cookie NEXT_LOCALE (hanya id/en), negara Vercel
 * (ID -> id, lainnya -> en), Accept-Language bila header negara tidak ada, terakhir id.
 */
export function detectVisitorLocale(input: {
  cookie?: string | null;
  country?: string | null;
  acceptLanguage?: string | null;
  userAgent?: string | null;
}): VisitorLocale {
  if (input.userAgent && BOT_USER_AGENT.test(input.userAgent)) return "id";
  if (isVisitorLocale(input.cookie)) return input.cookie;
  if (input.country) return input.country.toUpperCase() === "ID" ? "id" : "en";
  return (input.acceptLanguage && fromAcceptLanguage(input.acceptLanguage)) || "id";
}

/**
 * Bahasa pesan galat /api/* (di luar matcher proxy, jadi tanpa x-visitor-locale): `locale` dari body
 * bila id/en, lalu urutan yang sama dengan halaman (cookie NEXT_LOCALE, negara Vercel,
 * Accept-Language, id), supaya galat tidak berbeda bahasa dengan halaman yang memanggilnya.
 */
export function requestVisitorLocale(request: { headers: Headers }, bodyLocale?: unknown): VisitorLocale {
  if (isVisitorLocale(bodyLocale)) return bodyLocale;
  const cookie = new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]*)`).exec(request.headers.get("cookie") ?? "")?.[1];
  return detectVisitorLocale({
    cookie,
    country: request.headers.get("x-vercel-ip-country"),
    acceptLanguage: request.headers.get("accept-language"),
  });
}

/** Bahasa pengunjung pertama yang didukung, diurutkan menurut bobot q. */
function fromAcceptLanguage(header: string): VisitorLocale | undefined {
  return header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.split(";");
      // Nama parameter tidak peka huruf besar (RFC 9110): "Q=0.5" sama dengan "q=0.5".
      const q = params.map((p) => p.trim().toLowerCase()).find((p) => p.startsWith("q="));
      return { lang: tag.trim().split("-")[0].toLowerCase(), q: q ? Number(q.slice(2)) : 1 };
    })
    .filter((entry) => entry.q > 0)
    .sort((a, b) => b.q - a.q)
    .map((entry) => entry.lang)
    .find(isVisitorLocale);
}

/** Wilayah merchant (bahasa akun) sama dengan rute yang butuh login: /dashboard dan /onboarding. */
export const isMerchantPath = isProtectedPath;

/** Landing English: `/en` dan turunannya, segmen utuh (username `enak-salon` bukan). */
export function isEnglishPath(pathname: string): boolean {
  return pathname === "/en" || pathname.startsWith("/en/");
}

/**
 * Pengalihan landing Indonesia ke versi English: hanya `/` dan `/untuk/<slug>`, hanya bila bahasa
 * pengunjung en (bot selalu id, cookie id menang), dan tidak pernah di domain sendiri merchant
 * (di sana `/` adalah halaman booking, dan `/en` tidak ada).
 */
export function landingRedirect(input: {
  pathname: string;
  cookie?: string | null;
  country?: string | null;
  acceptLanguage?: string | null;
  userAgent?: string | null;
  isCustomDomain: boolean;
}): string | null {
  if (input.isCustomDomain) return null;
  const slug = /^\/untuk\/([^/]+)$/.exec(input.pathname)?.[1];
  // Slug tak dikenal tetap di halaman 404 Indonesia, bukan dialihkan ke 404 English.
  if (input.pathname !== "/" && !(slug && industryBySlug(slug))) return null;
  if (detectVisitorLocale(input) !== "en") return null;
  return input.pathname === "/" ? "/en" : `/en${input.pathname}`;
}

/**
 * Wilayah merchant: bahasa akun, bila kosong bahasa pengunjung. Wilayah pengunjung: awalan `/en`
 * selalu en, path lain bahasa pengunjung dari proxy.
 */
export function resolveRequestLocale(input: {
  pathname: string;
  visitorLocale: VisitorLocale;
  merchantLocale: Locale | null;
}): Locale {
  if (isMerchantPath(input.pathname)) return input.merchantLocale ?? input.visitorLocale;
  return isEnglishPath(input.pathname) ? "en" : input.visitorLocale;
}
