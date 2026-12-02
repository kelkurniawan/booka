import test from "node:test";
import assert from "node:assert/strict";

import industriesEn from "../../../messages/en/industries.json";
import industriesId from "../../../messages/id/industries.json";
import landingId from "../../../messages/id/landing.json";
import { INDUSTRIES, industryBySlug } from "@/lib/marketing/industries";
import { ROUTES } from "@/lib/routes";

test("tujuh slug berurutan dan unik", () => {
  assert.deepEqual(
    INDUSTRIES.map((i) => i.slug),
    ["salon", "barbershop", "restoran", "fotografer", "klinik", "kelas", "lapangan"],
  );
});

test("setiap slug dan contoh usaha punya teks di katalog", () => {
  for (const i of INDUSTRIES) {
    assert.ok(i.slug in industriesId && i.slug in industriesEn, i.slug);
    assert.ok(i.example in landingId.examples.biz, `${i.slug}: ${i.example}`);
  }
});

test("sitemap membaca INDUSTRIES, jadi lapangan ikut masuk", () => {
  const urls = INDUSTRIES.map((i) => ROUTES.industry(i.slug));
  assert.ok(urls.includes("/untuk/lapangan"));
});

test("industryBySlug dan ROUTES.industry", () => {
  assert.equal(industryBySlug("salon")?.slug, "salon");
  assert.equal(industryBySlug("spa"), undefined);
  assert.equal(ROUTES.industry("salon"), "/untuk/salon");
  assert.equal(ROUTES.industryEn("salon"), "/en/untuk/salon");
});
