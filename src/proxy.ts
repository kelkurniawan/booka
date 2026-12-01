import type { NextRequest } from "next/server";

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

  const response = await route(request);
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

async function route(request: NextRequest) {
  // x-forwarded-host bisa berupa daftar "a, b" bila melewati beberapa proxy;
  // yang pertama adalah host yang diminta pengunjung.
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "")
    .split(",")[0]
    .trim();
  if (host && !isAppHost(host, process.env.NEXT_PUBLIC_APP_URL)) {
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
     *     lewat sini akan menambah satu round-trip ke Auth per webhook)
     */
    "/((?!api|_next/static|_next/image|favicon.ico|sw\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|webmanifest)$).*)",
  ],
};
