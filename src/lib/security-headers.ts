// Header keamanan dipisah dari next.config.ts supaya bisa diuji unit.

/** Asal (skema + host) dari URL env; null bila kosong atau tidak valid. */
function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Tujuan kirim data pixel iklan (Meta, TikTok, GA4). Skrip vendornya sendiri
 * dimuat oleh loader ber-nonce, jadi cukup diizinkan lewat 'strict-dynamic';
 * yang perlu didaftarkan hanya endpoint fetch/beacon-nya. Gambar pixel sudah
 * tercakup `img-src https:`.
 */
const PIXEL_CONNECT = [
  "https://www.facebook.com",
  "https://connect.facebook.net",
  "https://*.tiktok.com",
  "https://*.tiktokw.us",
  "https://*.google-analytics.com",
  "https://*.analytics.google.com",
  "https://*.googletagmanager.com",
  // GA4 Google Signals dan tautan Google Ads mengirim beacon ke host ini.
  "https://*.g.doubleclick.net",
  "https://*.google.com",
  "https://*.google.co.id",
];

/** Direktif yang juga berlaku untuk respons di luar proxy (API, berkas statis). */
const BASE_DIRECTIVES = [
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
];

/**
 * CSP halaman HTML, dipasang proxy dengan nonce baru per request. Next membaca
 * nonce dari header CSP request dan memasangnya di skrip framework; skrip
 * milik app (pixel, JSON-LD) mengambilnya dari `x-nonce` atau dari DOM.
 *
 * - `'strict-dynamic'`: skrip ber-nonce boleh memuat skrip lain (chunk Next,
 *   loader pixel memuat fbevents.js/gtag.js), tanpa daftar host skrip.
 *   `'self'` hanya cadangan untuk peramban CSP2 yang belum mengenalnya.
 * - `'unsafe-eval'` hanya saat dev: React memakai eval untuk stack error.
 * - `style-src 'unsafe-inline'` disengaja: tema halaman publik, gaya inline
 *   React dan variabel CSS `themeToCssVars()` tidak bisa diberi nonce.
 * - `upgrade-insecure-requests` tidak dipasang saat dev supaya Supabase lokal
 *   lewat http tetap tersambung.
 */
export function buildCsp(nonce: string, { dev }: { dev: boolean }): string {
  const supabase = originOf(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const sentry = originOf(process.env.NEXT_PUBLIC_SENTRY_DSN);
  const connect = [
    "'self'",
    ...(supabase ? [supabase, supabase.replace(/^http/, "ws")] : []),
    ...(sentry ? [sentry] : []),
    ...PIXEL_CONNECT,
  ];
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "media-src 'self' blob: https:",
    "worker-src 'self'",
    // Midtrans Snap dan Xendit Invoice dibuka lewat redirect, tidak disematkan.
    "frame-src 'none'",
    "manifest-src 'self'",
    ...BASE_DIRECTIVES,
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/**
 * Header keamanan yang berlaku untuk SELURUH respons.
 *
 * HSTS sudah dipasang Vercel sendiri, jadi tidak diulang di sini.
 *
 * `frame-ancestors 'none'` adalah yang paling penting: tanpa itu, dashboard
 * merchant bisa dibingkai situs lain dan merchant yang sedang login bisa
 * ditipu mengklik tindakan merusak (clickjacking). X-Frame-Options ikut
 * dipasang untuk peramban lama yang belum mengenal frame-ancestors.
 *
 * CSP di sini hanya dasar untuk respons yang tidak lewat proxy (API, berkas
 * statis, sw.js). Halaman HTML mendapat `buildCsp()` dari proxy, yang
 * menimpa header ini.
 */
export const SECURITY_HEADERS = [
  {
    key: "Content-Security-Policy",
    value: BASE_DIRECTIVES.join("; "),
  },
  { key: "X-Frame-Options", value: "DENY" },
  // Mencegah peramban menebak-nebak tipe berkas. Relevan untuk bucket
  // merchant-media yang isinya diunggah merchant.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Halaman /pesanan/{token} menaruh token di path URL. Ini memastikan path
  // itu tidak pernah ikut terkirim ke domain lain lewat header Referer,
  // tidak bergantung pada nilai bawaan peramban.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

/**
 * Aturan header. Bila dua aturan cocok dengan kunci yang sama, yang TERAKHIR menang
 * (docs next.config headers), jadi aturan khusus harus ditaruh sesudah yang global.
 *
 * Token pesanan ada di path /pesanan/{token} dan ?e= di terima-kasih; di dua halaman itu
 * tidak ada Referer sama sekali, supaya tidak sampai ke skrip pixel di halaman tujuan.
 */
export const HEADER_RULES = [
  { source: "/:path*", headers: SECURITY_HEADERS },
  { source: "/pesanan/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
  { source: "/:username/terima-kasih", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
];
