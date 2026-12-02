import assert from "node:assert/strict";
import { test } from "node:test";

import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";

import { config, proxy } from "@/proxy";

import { buildCsp, HEADER_RULES } from "./security-headers";

// Cukup untuk pola yang dipakai di sini: `:nama*` = apa pun, `:nama` = satu segmen.
const cocok = (source: string, path: string) =>
  new RegExp(`^${source.replace(/:\w+\*/g, ".*").replace(/:\w+/g, "[^/]+")}$`).test(path);

/** Meniru Next: aturan yang cocok diterapkan berurutan, yang terakhir menang. */
function efektif(path: string, key: string): string | undefined {
  let nilai: string | undefined;
  for (const r of HEADER_RULES) {
    if (!cocok(r.source, path)) continue;
    for (const h of r.headers) if (h.key === key) nilai = h.value;
  }
  return nilai;
}

test("Referrer-Policy: no-referrer untuk /pesanan dan terima-kasih, bawaan untuk halaman lain", () => {
  assert.equal(efektif("/pesanan/abc", "Referrer-Policy"), "no-referrer");
  assert.equal(efektif("/salon/terima-kasih", "Referrer-Policy"), "no-referrer");
  assert.equal(efektif("/salon", "Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(efektif("/salon", "X-Frame-Options"), "DENY");
  assert.equal(efektif("/pesanan/abc", "X-Frame-Options"), "DENY");
});

const directive = (csp: string, name: string) =>
  csp.split("; ").find((d) => d === name || d.startsWith(`${name} `));

test("buildCsp: script-src ber-nonce dengan strict-dynamic, tanpa unsafe-inline", () => {
  const csp = buildCsp("abc123", { dev: false });
  assert.equal(directive(csp, "script-src"), "script-src 'self' 'nonce-abc123' 'strict-dynamic'");
  assert.equal(directive(csp, "default-src"), "default-src 'self'");
  assert.equal(directive(csp, "style-src"), "style-src 'self' 'unsafe-inline'");
  assert.equal(directive(csp, "frame-src"), "frame-src 'none'");
  assert.equal(directive(csp, "worker-src"), "worker-src 'self'");
  assert.ok(directive(csp, "upgrade-insecure-requests"));
  assert.doesNotMatch(csp, /unsafe-eval/);
});

test("buildCsp: unsafe-eval hanya saat dev", () => {
  const csp = buildCsp("n", { dev: true });
  assert.equal(directive(csp, "script-src"), "script-src 'self' 'nonce-n' 'strict-dynamic' 'unsafe-eval'");
  assert.equal(directive(csp, "upgrade-insecure-requests"), undefined);
});

test("buildCsp: direktif lama tetap ada", () => {
  const csp = buildCsp("n", { dev: false });
  for (const d of ["frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'"]) {
    assert.ok(csp.split("; ").includes(d), d);
  }
});

test("buildCsp: connect-src memuat Supabase (https + wss) dan Sentry dari env", () => {
  const prev = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, dsn: process.env.NEXT_PUBLIC_SENTRY_DSN };
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abcd.supabase.co";
    process.env.NEXT_PUBLIC_SENTRY_DSN = "https://key@o1.ingest.sentry.io/42";
    const connect = directive(buildCsp("n", { dev: false }), "connect-src")!.split(" ");
    for (const host of ["'self'", "https://abcd.supabase.co", "wss://abcd.supabase.co", "https://o1.ingest.sentry.io"]) {
      assert.ok(connect.includes(host), host);
    }
    assert.ok(!connect.some((h) => h.includes("key@")), "kunci DSN tidak bocor ke header");

    delete process.env.NEXT_PUBLIC_SENTRY_DSN;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "bukan url";
    const tanpa = directive(buildCsp("n", { dev: false }), "connect-src")!;
    assert.doesNotMatch(tanpa, /supabase|sentry|bukan/);
  } finally {
    for (const [k, v] of [["NEXT_PUBLIC_SUPABASE_URL", prev.url], ["NEXT_PUBLIC_SENTRY_DSN", prev.dsn]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("buildCsp: connect-src mengizinkan beacon GA4 Signals/Ads; img-src sudah mencakup https:", () => {
  const csp = buildCsp("n", { dev: false });
  const connect = directive(csp, "connect-src")!.split(" ");
  for (const host of ["https://*.g.doubleclick.net", "https://*.google.com", "https://*.google.co.id"]) {
    assert.ok(connect.includes(host), host);
  }
  assert.ok(directive(csp, "img-src")!.split(" ").includes("https:"));
});

/** Jalankan fn dengan env sementara; undefined = hapus. Dikembalikan sesudahnya. */
async function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>) {
  const prev = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const set = (v: Record<string, string | undefined>) => {
    for (const [k, val] of Object.entries(v)) {
      if (val === undefined) delete process.env[k];
      else process.env[k] = val;
    }
  };
  set(vars);
  try {
    await fn();
  } finally {
    set(prev);
  }
}

/** Nonce di CSP respons harus sama dengan yang diteruskan ke render lewat header request. */
function nonceOf(response: Response): string {
  const csp = response.headers.get("content-security-policy") ?? "";
  const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
  assert.ok(nonce, csp);
  // NextResponse.next/rewrite({ request }) meneruskan header request lewat x-middleware-request-*.
  assert.equal(response.headers.get("x-middleware-request-x-nonce"), nonce);
  assert.equal(response.headers.get("x-middleware-request-content-security-policy"), csp);
  return nonce;
}

test("proxy: nonce baru per request, sama di header respons dan header request yang diteruskan", () =>
  withEnv({ NEXT_PUBLIC_SUPABASE_URL: undefined, NEXT_PUBLIC_APP_URL: "http://localhost:3000" }, async () => {
    const a = nonceOf(await proxy(new NextRequest("http://localhost:3000/")));
    const b = nonceOf(await proxy(new NextRequest("http://localhost:3000/")));
    assert.notEqual(a, b);
  }));

test("proxy matcher: hanya segmen /api yang dilewati, bukan username berawalan api", () => {
  const runs = (url: string) => unstable_doesMiddlewareMatch({ config, url });
  assert.equal(runs("/apik-salon"), true);
  assert.equal(runs("/apik-salon/terima-kasih"), true);
  assert.equal(runs("/salon"), true);
  assert.equal(runs("/api"), false);
  assert.equal(runs("/api/pesanan/x/bayar"), false);
  assert.equal(runs("/_next/static/chunk.js"), false);
  assert.equal(runs("/sw.js"), false);
});

test("proxy: path dan bahasa pengunjung diteruskan ke render, header palsu ditimpa", () =>
  withEnv({ NEXT_PUBLIC_SUPABASE_URL: undefined, NEXT_PUBLIC_APP_URL: "http://localhost:3000" }, async () => {
    const response = await proxy(
      new NextRequest("http://localhost:3000/salon", {
        headers: { "x-vercel-ip-country": "US", "x-visitor-locale": "zh", "x-pathname": "/dashboard" },
      }),
    );
    assert.equal(response.headers.get("x-middleware-request-x-pathname"), "/salon");
    assert.equal(response.headers.get("x-middleware-request-x-visitor-locale"), "en");
  }));

test("proxy: domain sendiri merchant juga meneruskan nonce dan bahasa saat rewrite", () =>
  withEnv(
    {
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      NEXT_PUBLIC_SUPABASE_URL: "https://abcd.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "kunci",
    },
    async () => {
      const realFetch = globalThis.fetch;
      globalThis.fetch = async () => Response.json("salon");
      try {
        const response = await proxy(
          new NextRequest("https://booking.salon-uji.id/", {
            headers: { host: "booking.salon-uji.id", "x-vercel-ip-country": "US" },
          }),
        );
        assert.match(response.headers.get("x-middleware-rewrite") ?? "", /\/salon$/);
        nonceOf(response);
        assert.equal(response.headers.get("x-middleware-request-x-pathname"), "/");
        assert.equal(response.headers.get("x-middleware-request-x-visitor-locale"), "en");
      } finally {
        globalThis.fetch = realFetch;
      }
    },
  ));
