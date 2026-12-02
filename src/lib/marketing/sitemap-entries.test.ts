import assert from "node:assert/strict";
import test from "node:test";

import { staticSitemapEntries } from "@/lib/marketing/sitemap-entries";

const entries = staticSitemapEntries(new URL("https://marky.id"));

test("sitemap memuat beranda dan /untuk dalam id dan en", () => {
  const urls = entries.map((e) => e.url);
  for (const path of ["/", "/en", "/untuk/salon", "/en/untuk/salon", "/en/untuk/lapangan", "/syarat", "/privasi"]) {
    assert.ok(urls.includes(`https://marky.id${path}`), path);
  }
  assert.ok(!urls.includes("https://marky.id/en/syarat"));
});

test("entri landing membawa hreflang id, en, dan x-default", () => {
  const en = entries.find((e) => e.url === "https://marky.id/en");
  assert.deepEqual(en?.alternates?.languages, {
    id: "https://marky.id/",
    en: "https://marky.id/en",
    "x-default": "https://marky.id/en",
  });
});
