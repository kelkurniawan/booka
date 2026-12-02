import { NextResponse, type NextRequest } from "next/server";

import { LOCALE_COOKIE } from "@/i18n/cookie";
import { detectVisitorLocale, landingRedirect } from "@/i18n/detect";
import { handleCustomDomain } from "@/lib/domains/proxy";
import { isAppHost } from "@/lib/domains/routing";
import { buildCsp } from "@/lib/security-headers";
import { updateSession } from "@/lib/supabase/proxy";

/**
 * Next.js 16 mengganti nama konvensi `middleware.ts` menjadi `proxy.ts`
 * dengan named export `proxy`.
 *
 * Request lewat domain sendiri merchant (paket Studio) ditangani terpisah
 * dan TIDAK melewati updateSession: di sana hanya halaman publik yang
 * hidup, jadi tidak ada sesi yang perlu disegarkan.
 */
export async function proxy(request: NextRequest) {
  // Nonce baru per request. Next membaca nonce dari header CSP request saat
  // render dan memasangnya di skripnya sendiri; header request ini diteruskan
  // oleh setiap NextResponse.next/rewrite({ request }) di bawah.
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce, { dev: process.env.NODE_ENV === "development" });
  request.headers.set("x-nonce", nonce);
  request.headers.set("content-security-policy", csp);
  // Dibaca src/i18n/request.ts. Dipasang sebelum percabangan supaya domain sendiri ikut membawanya,
  // dan selalu ditimpa supaya nilai kiriman klien tidak pernah dipakai.
  request.headers.set("x-pathname", request.nextUrl.pathname);
  const visitor = {
    cookie: request.cookies.get(LOCALE_COOKIE)?.value,
    country: request.headers.get("x-vercel-ip-country"),
    acceptLanguage: request.headers.get("accept-language"),
    userAgent: request.headers.get("user-agent"),
  };
  request.headers.set("x-visitor-locale", detectVisitorLocale(visitor));

  // x-forwarded-host bisa berupa daftar "a, b" bila melewati beberapa proxy;
  // yang pertama adalah host yang diminta pengunjung.
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "")
    .split(",")[0]
    .trim();
  const isCustomDomain = Boolean(host) && !isAppHost(host, process.env.NEXT_PUBLIC_APP_URL);

  const target = landingRedirect({ ...visitor, pathname: request.nextUrl.pathname, isCustomDomain });
  const response = target ? redirectToEnglish(request, target) : await route(request, host, isCustomDomain);
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

/** 302, bukan 301: tujuannya bergantung negara dan cookie, jadi tidak boleh disimpan cache mana pun. */
function redirectToEnglish(request: NextRequest, pathname: string) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  const response = NextResponse.redirect(url, 302);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Vary", "Cookie, Accept-Language");
  return response;
}

async function route(request: NextRequest, host: string, isCustomDomain: boolean) {
  if (isCustomDomain) {
    const handled = await handleCustomDomain(request, host);
    if (handled) return handled;
  }
  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Jalankan pada semua path kecuali:
     *   - aset build Next.js (_next/static, _next/image)
     *   - favicon dan berkas statis di /public
     *   - /sw.js: service worker web push harus disajikan apa adanya dari
     *     root; tanpa pengecualian ini ia dihitung sebagai halaman
     *     /[username] dan melewati updateSession (Keputusan 14)
     *   - route handler di /api (menangani sesinya sendiri; membiarkannya
     *     lewat sini akan menambah satu round-trip ke Auth per webhook).
     *     Hanya segmen /api utuh: username berawalan "api" (/apik-salon)
     *     tetap butuh nonce CSP, sesi, dan header bahasa.
     */
    "/((?!api(?:/|$)|_next/static|_next/image|favicon.ico|sw\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|webmanifest)$).*)",
  ],
};
