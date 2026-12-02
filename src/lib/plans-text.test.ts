import assert from "node:assert/strict";
import test from "node:test";

import { createTranslator } from "use-intl/core";

import billingEn from "../../messages/en/billing.json";
import billingId from "../../messages/id/billing.json";
import billingJa from "../../messages/ja/billing.json";
import billingZh from "../../messages/zh/billing.json";
import { COMING_SOON_LABEL, EARLY_ACCESS_DETAIL, EARLY_ACCESS_NOTE, PLANS } from "@/lib/plans";
import { earlyAccessText, planText } from "@/lib/plans-text";

const CATALOGS = { id: billingId, en: billingEn, zh: billingZh, ja: billingJa };
const tr = (locale: keyof typeof CATALOGS) =>
  createTranslator({ locale, messages: { billing: CATALOGS[locale] }, namespace: "billing" }) as never;

test("katalog id sama persis dengan PLANS dan teks masa awal", () => {
  const t = tr("id");
  for (const plan of PLANS) {
    const text = planText(t, plan);
    assert.equal(text.name, plan.name);
    assert.equal(text.price, plan.price);
    assert.equal(text.period, plan.period);
    assert.equal(text.audience, plan.audience);
    assert.deepEqual(text.features, plan.features.map((f) => ({ label: f.label, comingSoon: f.comingSoon === true })));
  }
  assert.deepEqual(earlyAccessText(t), { note: EARLY_ACCESS_NOTE, detail: EARLY_ACCESS_DETAIL, comingSoon: COMING_SOON_LABEL });
});

test("en/zh/ja memuat semua paket dan kuota Starter", () => {
  for (const locale of ["en", "zh", "ja"] as const) {
    const text = planText(tr(locale), PLANS[0]);
    assert.match(text.features[0].label, /10/);
    for (const plan of PLANS) assert.ok(planText(tr(locale), plan).features.length === plan.features.length);
  }
});
