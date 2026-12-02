import assert from "node:assert/strict";
import { test } from "node:test";
import { createTranslator } from "use-intl/core";

import type { Locale } from "@/i18n/locales";

import en from "../../../messages/en/analytics.json";
import ja from "../../../messages/ja/analytics.json";
import zh from "../../../messages/zh/analytics.json";
import type { Ax, Tx } from "./ax";
import { pctText, rate, rpShort, sampleGate, trend } from "./format";

const axOf = (locale: Locale, analytics: object): Ax => ({
  t: createTranslator({ locale, messages: { analytics } as never, namespace: "analytics" as never }) as unknown as Tx,
  locale,
});

test("rpShort", () => {
  assert.equal(rpShort(18450000), "Rp18,4 jt");
  assert.equal(rpShort(340000), "Rp340 rb");
  assert.equal(rpShort(900), "Rp900");
  assert.equal(rpShort(2000000), "Rp2 jt");
});

test("rpShort per bahasa: en M/K, zh dan ja per 万", () => {
  assert.equal(rpShort(18450000, axOf("en", en)), "Rp18.4M");
  assert.equal(rpShort(340000, axOf("en", en)), "Rp340K");
  assert.equal(rpShort(18450000, axOf("zh", zh)), "Rp1,845万");
  assert.equal(rpShort(18450000, axOf("ja", ja)), "Rp1,845万");
  assert.equal(rpShort(340000, axOf("zh", zh)), "Rp34万");
  assert.equal(rpShort(9000, axOf("ja", ja)), "Rp9,000");
});

test("rate, sampleGate, pctText", () => {
  assert.equal(rate(1, 0), null);
  assert.equal(rate(1, 4), 0.25);
  assert.equal(sampleGate(9), false);
  assert.equal(sampleGate(10), true);
  assert.equal(pctText(0.063, 142), "6,3%");
  assert.equal(pctText(0.5, 4), "Data belum cukup");
  assert.equal(pctText(null, 142), "Data belum cukup");
});

test("trend", () => {
  assert.deepEqual(trend(112, 100, { higherIsBetter: true, unit: "pct", whole: 50 }), {
    text: "naik 12%", tone: "good", arrow: "▲",
  });
  assert.deepEqual(trend(0.111, 0.091, { higherIsBetter: false, unit: "point", whole: 171 }), {
    text: "naik 2 poin", tone: "bad", arrow: "▲",
  });
  assert.equal(trend(0.08, 0.092, { higherIsBetter: false, unit: "point", whole: 171 }).text, "turun 1,2 poin");
  assert.equal(trend(0.08, 0.092, { higherIsBetter: false, unit: "point", whole: 171 }).tone, "good");
  assert.equal(trend(5, null, { higherIsBetter: true, unit: "pct", whole: 50 }).tone, "flat");
  assert.equal(trend(5, 0, { higherIsBetter: true, unit: "pct", whole: 50 }).text, "Data belum cukup");
  assert.equal(trend(0, 0, { higherIsBetter: true, unit: "pct", whole: 50 }).text, "Data belum cukup");
  assert.equal(trend(0.2, 0, { higherIsBetter: true, unit: "point", whole: 50 }).text, "naik 20 poin");
  assert.equal(trend(100, 100, { higherIsBetter: true, unit: "pct", whole: 50 }).text, "tetap");
  assert.deepEqual(trend(9, 1, { higherIsBetter: true, unit: "pct", whole: 3 }), {
    text: "Data belum cukup", tone: "flat", arrow: "",
  });
});
