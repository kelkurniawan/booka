import assert from "node:assert/strict";
import { before, test } from "node:test";

import type { Section } from "@/lib/analytics/types";

import type { AnalyticsCsvDeps, handleAnalyticsCsv as Handle } from "./route";

let handle: typeof Handle;
before(async () => {
  ({ handleAnalyticsCsv: handle } = await import("./route"));
});

const NOW = new Date("2026-11-30T05:00:00Z");
const fail = (code: "ANALYTICS_RANGE_INVALID" | "ANALYTICS_LOAD_FAILED"): Section<never> => ({ ok: false, code, message: "x" });

function deps(over: Partial<AnalyticsCsvDeps> = {}): AnalyticsCsvDeps {
  return {
    getUser: async () => ({ id: "u" }),
    getTier: async () => "STUDIO",
    now: NOW,
    loaders: () => ({
      overview: async () => ({ ok: true, data: { current: { revenue: 150000, paid_bookings: 3 }, previous: { revenue: 100000 } } as never }),
      revenue: async () => ({ ok: true, data: { buckets: [], methods: { gateway: 1, cash: 2, qris_cashier: 0, transfer: 0, other: 0 }, owed: 0, owed_count: 0, dp_held: 0 } as never }),
      loss: async () => ({ ok: true, data: { cancels: [], no_show_by_dow: [] } }),
      timing: async () => ({ ok: true, data: { heat: [], hours: { start: 8, end: 20 }, lead: [], customers: [] } }),
      resources: async () => ({
        ok: true,
        data: { services: [{ service_id: "s", name: '=HYPERLINK("x"), "Potong"', revenue: 5000, confirmed: 2 }], staff: null, courts: null, tables: null },
      }),
      channels: async () => ({ ok: true, data: { revenue_by_channel: [], links: [], vouchers: [{ voucher_id: "v", code: "@PROMO", used: 1, discount: 100, revenue: 900, new_customers: 1 }] } }),
      orders: async () => ({ ok: true, data: null }),
      notifications: async () => ({ ok: true, data: [] }),
      funnel: async () => ({ ok: true, data: { steps: [], worstStep: null, channels: [] } as never }),
    }),
    ...over,
  };
}
const sp = { periode: "30" };

test("hari CSV memakai nama hari ISO: 7 Minggu, 1 Senin", async () => {
  const base = deps();
  const r = await handle(sp, {
    ...base,
    loaders: (p) => ({
      ...base.loaders(p),
      loss: async () => ({ ok: true, data: { cancels: [], no_show_by_dow: [{ dow: 7, marked: 4, no_show: 1 }, { dow: 1, marked: 2, no_show: 0 }] } }),
      timing: async () => ({ ok: true, data: { heat: [{ dow: 7, hour: 9, n: 3 }], hours: { start: 8, end: 20 }, lead: [], customers: [] } }),
    }),
  });
  const body = await r.text();
  assert.match(body, /Minggu,4,1/);
  assert.match(body, /Senin,2,0/);
  assert.match(body, /Minggu,9,3/);
  assert.doesNotMatch(body, /0=Minggu/);
});

test("tanpa user -> 401 UNAUTHENTICATED", async () => {
  const r = await handle(sp, deps({ getUser: async () => null }));
  assert.equal(r.status, 401);
  assert.equal((await r.json()).error, "UNAUTHENTICATED");
});

test("bukan STUDIO -> 403 ANALYTICS_TIER_REQUIRED", async () => {
  for (const tier of ["FREE", "PRO", null]) {
    const r = await handle(sp, deps({ getTier: async () => tier }));
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { error: "ANALYTICS_TIER_REQUIRED", message: "Unduh analitik khusus paket Studio." });
  }
});

test("rentang tidak valid -> 400", async () => {
  const base = deps();
  const r = await handle(sp, { ...base, loaders: (p) => ({ ...base.loaders(p), overview: async () => fail("ANALYTICS_RANGE_INVALID") }) });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, "ANALYTICS_RANGE_INVALID");
});

test("sukses -> 200 csv, attachment, nama berkas tanggal WIB, sel aman", async () => {
  const r = await handle(sp, deps());
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "text/csv; charset=utf-8");
  // 30 hari berakhir 30 Nov (hari terakhir, `to` eksklusif = 1 Des)
  assert.equal(r.headers.get("content-disposition"), 'attachment; filename="analitik-2026-11-01-2026-11-30.csv"');
  const buf = Buffer.from(await r.clone().arrayBuffer());
  assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]); // text() membuang BOM, jadi periksa byte
  const t = await r.text();
  assert.ok(t.includes("150000"));
  assert.ok(!t.includes("Rp"));
  assert.ok(t.includes(`"'=HYPERLINK(""x""), ""Potong"""`));
  assert.ok(t.includes("'@PROMO"));
});

test("bagian gagal lain -> tetap 200, ditandai di CSV", async () => {
  const base = deps();
  const r = await handle(sp, { ...base, loaders: (p) => ({ ...base.loaders(p), loss: async () => fail("ANALYTICS_LOAD_FAILED") }) });
  assert.equal(r.status, 200);
  const t = await r.text();
  assert.ok(t.includes("Bagian ini gagal dimuat."));
  assert.ok(t.includes("150000"));
});

test("loader melempar tidak merusak unduhan", async () => {
  const base = deps();
  const r = await handle(sp, {
    ...base,
    loaders: (p) => ({
      ...base.loaders(p),
      timing: async () => {
        throw new Error("boom");
      },
    }),
  });
  assert.equal(r.status, 200);
  assert.ok((await r.text()).includes("Bagian ini gagal dimuat."));
});

test("RANGE_INVALID dari loader non-overview -> 400", async () => {
  const base = deps();
  const r = await handle(sp, { ...base, loaders: (p) => ({ ...base.loaders(p), channels: async () => fail("ANALYTICS_RANGE_INVALID") }) });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, "ANALYTICS_RANGE_INVALID");
});

test("401 dan 403 tidak memanggil loader", async () => {
  for (const over of [{ getUser: async () => null }, { getTier: async () => "PRO" }]) {
    let bound = 0;
    const base = deps();
    await handle(sp, { ...base, ...over, loaders: (p) => (bound++, base.loaders(p)) });
    assert.equal(bound, 0);
  }
});

test("cek paket gagal -> 500 ANALYTICS_LOAD_FAILED, bukan 403", async () => {
  const r = await handle(sp, deps({ getTier: async () => { throw new Error("db"); } }));
  assert.equal(r.status, 500);
  assert.deepEqual(await r.json(), { error: "ANALYTICS_LOAD_FAILED", message: "Bagian ini gagal dimuat." });
});

test("loader mengembalikan data rusak (build melempar) -> 500 terpetakan", async () => {
  const base = deps();
  const r = await handle(sp, { ...base, loaders: (p) => ({ ...base.loaders(p), loss: async () => ({ ok: true, data: null as never }) }) });
  assert.equal(r.status, 500);
  assert.equal((await r.json()).error, "ANALYTICS_LOAD_FAILED");
});
