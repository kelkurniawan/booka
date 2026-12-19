import assert from "node:assert/strict";
import test from "node:test";

import { createTranslator } from "use-intl/core";

import industriesEn from "../../../messages/en/industries.json";
import landingEn from "../../../messages/en/landing.json";
import industriesId from "../../../messages/id/industries.json";
import landingId from "../../../messages/id/landing.json";
import visitorCommonEn from "../../../messages/en/visitorCommon.json";
import { PLAN_COMPARISON } from "@/lib/plans";
import { BIZ_EXAMPLE_SLUGS, findSlopChars } from "@/lib/marketing/content";
import { INDUSTRIES } from "@/lib/marketing/industries";
import {
  agendaRows,
  bizExample,
  comparisonRows,
  industryText,
  landingAlternates,
  landingFaqs,
  messageExamples,
  policies,
  qrisRows,
  type CatalogT,
} from "@/lib/marketing/landing-text";

// Teks landing Indonesia yang disetujui (DECISIONS #52), direkam dengan EARLY_ACCESS_FREE = true.
// Saat teksnya sengaja diubah, rekam ulang berkas ini bersama katalognya.
import golden from "./testdata/landing-id-golden.json";

const CATALOGS = {
  id: { landing: landingId, industries: industriesId },
  en: { landing: landingEn, industries: industriesEn },
};
const tr = (locale: keyof typeof CATALOGS, namespace: "landing" | "industries") =>
  createTranslator({ locale, messages: CATALOGS[locale], namespace }) as unknown as CatalogT;

const industriesFor = (locale: keyof typeof CATALOGS) =>
  INDUSTRIES.map((i) => industryText(tr(locale, "landing"), tr(locale, "industries"), i));

test("katalog id sama persis dengan teks landing yang direkam", () => {
  const t = tr("id", "landing");
  assert.deepEqual(landingFaqs(t), golden.faqs);
  assert.deepEqual(policies(t), golden.policies);
  assert.deepEqual(BIZ_EXAMPLE_SLUGS.map((s) => bizExample(t, s)), golden.bizExamples);
  assert.deepEqual(messageExamples(t), golden.messageExamples);
  assert.deepEqual(qrisRows(t), golden.qrisRows);
  assert.deepEqual(agendaRows(t), golden.agendaRows);
  assert.deepEqual(comparisonRows(t), golden.comparison);
  assert.deepEqual(comparisonRows(t), PLAN_COMPARISON);
  assert.deepEqual(industriesFor("id"), golden.industries);
});

test("en: isi lengkap dengan jumlah yang sama seperti id", () => {
  const id = tr("id", "landing");
  const en = tr("en", "landing");
  assert.equal(landingFaqs(en).length, landingFaqs(id).length);
  assert.equal(policies(en).length, policies(id).length);
  assert.deepEqual(
    comparisonRows(en).map((r) => Object.values(r.values).map((v) => v === null)),
    PLAN_COMPARISON.map((r) => Object.values(r.values).map((v) => v === null)),
  );
  assert.equal(comparisonRows(en)[0].values.STARTER, "10");
  assert.ok(messageExamples(en).every((m) => m.linkPath.startsWith("/pesanan/")));
  // Ketersediaan paket terisi, tidak tersisa {proStudio} mentah.
  assert.doesNotMatch(JSON.stringify(industriesFor("en")), /\{\w+\}/);
});

for (const locale of ["id", "en"] as const) {
  test(`${locale}: batas metadata dan jumlah isi per jenis usaha`, () => {
    for (const i of industriesFor(locale)) {
      assert.ok(i.metaTitle.length <= 60, `${i.slug} metaTitle ${i.metaTitle.length}`);
      assert.ok(
        i.metaDescription.length >= 70 && i.metaDescription.length <= 160,
        `${i.slug} metaDescription ${i.metaDescription.length}`,
      );
      assert.equal(i.points.length, 3, i.slug);
      assert.ok(i.faqs.length === 2 || i.faqs.length === 3, i.slug);
      assert.ok(i.example.items.length === 3, i.slug);
    }
  });

  test(`${locale}: tanpa em dash, en dash, · atau panah`, () => {
    assert.deepEqual(findSlopChars(CATALOGS[locale]), []);
  });
}

test("findSlopChars menemukan karakter terlarang", () => {
  assert.deepEqual(findSlopChars({ a: ["ok", "x — y"] }), ["$.a[1]"]);
});

test("lapangan menyebut semua olahraga dan manfaat utamanya", () => {
  const lapangan = industriesFor("id").find((i) => i.slug === "lapangan");
  assert.ok(lapangan);
  assert.equal(lapangan.name, "Lapangan olahraga");
  const text = [lapangan.metaDescription, lapangan.h1, lapangan.intro, ...lapangan.points.map((p) => p.body)].join(" ");
  for (const sport of ["padel", "futsal", "mini soccer", "badminton", "tenis"]) {
    assert.ok(text.toLowerCase().includes(sport), `metadeskripsi memuat ${sport}`);
  }
  assert.ok(lapangan.points.some((p) => p.title.includes("jam ramai")), "ada manfaat harga jam ramai");
  assert.ok(lapangan.points.some((p) => p.title.includes("ganda")), "ada manfaat tanpa bentrok");
});

test("hreflang landing: id, en, dan x-default ke English", () => {
  assert.deepEqual(landingAlternates("id", "/"), {
    canonical: "/",
    languages: { id: "/", en: "/en", "x-default": "/en" },
  });
  assert.deepEqual(landingAlternates("en", "/"), {
    canonical: "/en",
    languages: { id: "/", en: "/en", "x-default": "/en" },
  });
  assert.deepEqual(landingAlternates("en", "/untuk/salon"), {
    canonical: "/en/untuk/salon",
    languages: { id: "/untuk/salon", en: "/en/untuk/salon", "x-default": "/en/untuk/salon" },
  });
});

test("catatan dokumen hukum dalam English persis", () => {
  assert.equal(
    visitorCommonEn.legalNotice,
    "This document is in Indonesian. The Indonesian version is the governing version.",
  );
});
