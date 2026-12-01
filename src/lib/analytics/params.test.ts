import assert from "node:assert/strict";
import { test } from "node:test";
import { analyticsHref, parseAnalyticsParams } from "./params";

const now = new Date("2026-12-01T05:00:00Z");
const UUID = "123e4567-e89b-12d3-a456-426614174000";

test("bawaan", () => {
  const p = parseAnalyticsParams({}, now);
  assert.deepEqual(p, {
    period: 30, compare: true, serviceId: null, bucket: "day",
    to: "2026-12-01T17:00:00.000Z", from: "2026-11-01T17:00:00.000Z",
  });
});

test("periode, banding, layanan", () => {
  assert.equal(parseAnalyticsParams({ periode: "90" }, now).bucket, "week");
  assert.equal(parseAnalyticsParams({ periode: "365" }, now).bucket, "month");
  assert.equal(parseAnalyticsParams({ periode: "abc" }, now).period, 30);
  assert.equal(parseAnalyticsParams({ periode: "14" }, now).period, 30);
  assert.equal(parseAnalyticsParams({ banding: "0" }, now).compare, false);
  assert.equal(parseAnalyticsParams({ layanan: "x" }, now).serviceId, null);
  assert.equal(parseAnalyticsParams({ layanan: UUID }, now).serviceId, UUID);
});

test("batas hari WIB: 23.30 WIB masih hari itu", () => {
  const p = parseAnalyticsParams({}, new Date("2026-11-30T16:30:00Z"));
  assert.equal(p.to, "2026-11-30T17:00:00.000Z");
});

test("analyticsHref", () => {
  const base = parseAnalyticsParams({ periode: "90", layanan: UUID }, now);
  assert.equal(analyticsHref({ serviceId: null }, base), "/dashboard/analitik?periode=90");
  assert.equal(analyticsHref({ compare: false }, base), `/dashboard/analitik?periode=90&banding=0&layanan=${UUID}`);
  assert.equal(analyticsHref({ period: 7 }, base), `/dashboard/analitik?periode=7&layanan=${UUID}`);
});
