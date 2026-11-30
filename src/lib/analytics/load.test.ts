import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeClient } from "@/lib/testing/fake-supabase";
import type { AnalyticsParams } from "./params";
import {
  loadChannels, loadFunnel, loadLoss, loadNotifications, loadOrders, loadOverview, loadResources, loadRevenue, loadTiming,
} from "./load";

const P: AnalyticsParams = {
  period: 30, compare: true, serviceId: "11111111-1111-1111-1111-111111111111",
  from: "2026-11-01T17:00:00.000Z", to: "2026-12-01T17:00:00.000Z", bucket: "day",
};
const RANGE = { p_from: P.from, p_to: P.to };
const SVC = { ...RANGE, p_service_id: P.serviceId };

const cases = [
  ["analytics_overview", loadOverview, SVC],
  ["analytics_revenue", loadRevenue, { ...SVC, p_bucket: "day" }],
  ["analytics_loss", loadLoss, SVC],
  ["analytics_timing", loadTiming, SVC],
  ["analytics_resources", loadResources, SVC],
  ["analytics_channels", loadChannels, RANGE],
  ["analytics_orders", loadOrders, RANGE],
  ["analytics_notifications", loadNotifications, RANGE],
] as const;

for (const [name, load, args] of cases) {
  test(`${name}: sukses mengirim parameter persis`, async () => {
    const { client, rpcCalls } = fakeClient({}, { [name]: () => ({ data: { x: 1 } }) });
    const r = await load(client as never, P);
    assert.deepEqual(r, { ok: true, data: { x: 1 } });
    assert.deepEqual(rpcCalls, [{ name, args }]);
  });
  test(`${name}: BK105 -> ANALYTICS_RANGE_INVALID`, async () => {
    const { client } = fakeClient({}, { [name]: () => ({ data: null, error: { code: "BK105", message: "Rentang analitik tidak valid" } }) });
    assert.deepEqual(await load(client as never, P), {
      ok: false, code: "ANALYTICS_RANGE_INVALID", message: "Rentang analitik tidak valid.",
    });
  });
  test(`${name}: error lain -> ANALYTICS_LOAD_FAILED tanpa teks Postgres`, async (t) => {
    t.mock.method(console, "error", () => {});
    const { client } = fakeClient({}, { [name]: () => ({ data: null, error: { code: "42P01", message: "relation secret_tbl missing" } }) });
    const r = await load(client as never, P);
    assert.deepEqual(r, { ok: false, code: "ANALYTICS_LOAD_FAILED", message: "Bagian ini gagal dimuat." });
    assert.ok(!JSON.stringify(r).includes("secret_tbl"));
  });
  test(`${name}: lemparan tidak bocor`, async (t) => {
    t.mock.method(console, "error", () => {});
    const r = await load({ rpc: () => { throw new Error("boom"); } } as never, P);
    assert.deepEqual(r, { ok: false, code: "ANALYTICS_LOAD_FAILED", message: "Bagian ini gagal dimuat." });
  });
}

test("loadFunnel: tanpa serviceId, membungkus summarizeFunnel", async () => {
  const row = { channel: "ig_bio", views: 10, service_views: 5, checkouts: 3, booked: 2, paid: 1, revenue: 50000 };
  const { client, rpcCalls } = fakeClient({}, { funnel_summary: () => ({ data: [row] }) });
  const r = await loadFunnel(client as never, P);
  assert.deepEqual(rpcCalls, [{ name: "funnel_summary", args: RANGE }]);
  assert.ok(r.ok && JSON.stringify(r.data).includes("Bio Instagram"));
});

test("loadFunnel: BK105 dan error lain dipetakan", async (t) => {
  t.mock.method(console, "error", () => {});
  const a = fakeClient({}, { funnel_summary: () => ({ data: null, error: { code: "BK105" } }) });
  assert.equal((await loadFunnel(a.client as never, P) as { code: string }).code, "ANALYTICS_RANGE_INVALID");
  const b = fakeClient({}, { funnel_summary: () => ({ data: null, error: { code: "X", message: "pg" } }) });
  assert.equal((await loadFunnel(b.client as never, P) as { code: string }).code, "ANALYTICS_LOAD_FAILED");
});
