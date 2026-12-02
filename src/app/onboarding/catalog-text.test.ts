import assert from "node:assert/strict";
import { test } from "node:test";

import { createTranslator } from "use-intl/core";

import { BUSINESS_CATEGORIES } from "@/lib/business/catalog";

import { idMessages } from "../../../messages/id";
import en from "../../../messages/en/onboarding.json";
import ja from "../../../messages/ja/onboarding.json";
import zh from "../../../messages/zh/onboarding.json";

import { categoryLabel, priceHintText, templateName, typeLabel, type OnboardingT } from "./catalog-text";

const translator = (messages: unknown, locale: "en" | "zh" | "ja") =>
  createTranslator({ locale, messages, namespace: "onboarding" } as never) as unknown as OnboardingT;

const tId = createTranslator({ locale: "id", messages: idMessages, namespace: "onboarding" });

test("katalog id: teks tampil persis teks katalog TypeScript", () => {
  for (const category of BUSINESS_CATEGORIES) {
    assert.equal(categoryLabel(tId, category), category.label);
    for (const type of category.types) {
      assert.equal(typeLabel(tId, type), type.label);
      type.templates.forEach((template, index) => {
        assert.equal(templateName(tId, type.slug, index, template), template.name);
        assert.equal(priceHintText(tId, template.priceHint), template.priceHint);
      });
    }
  }
});

test("en, zh, ja punya terjemahan untuk setiap kategori, jenis, dan template", () => {
  for (const [locale, messages] of [["en", en], ["zh", zh], ["ja", ja]] as const) {
    const t = translator({ onboarding: messages }, locale);
    const has = (t as unknown as { has: (k: string) => boolean }).has;
    for (const category of BUSINESS_CATEGORIES) {
      assert.ok(has(`catalog.categories.${category.id}`), `${locale} ${category.id}`);
      for (const type of category.types) {
        const key = type.slug.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
        // Tanpa kunci, helper jatuh ke teks Indonesia; tiap bahasa wajib punya kuncinya.
        assert.ok(has(`catalog.types.${key}`), `${locale} ${type.slug}`);
        type.templates.forEach((_, index) => {
          assert.ok(has(`catalog.templates.${key}.${index + 1}`), `${locale} ${type.slug} #${index + 1}`);
        });
      }
    }
  }
});

test("teks bantu harga diterjemahkan dengan rentang harga tetap", () => {
  const t = translator({ onboarding: en }, "en");
  assert.equal(priceHintText(t, "Umumnya Rp 40.000-80.000"), "Typically Rp 40.000-80.000");
  assert.equal(
    priceHintText(t, "Harga per jam. Umumnya Rp 150.000-350.000"),
    "Price per hour. Typically Rp 150.000-350.000",
  );
  assert.equal(priceHintText(t, "Bentuk lain"), "Bentuk lain");
});

test("kunci katalog yang hilang melempar di luar produksi, bukan jatuh diam-diam ke teks Indonesia", () => {
  const empty = createTranslator({ locale: "en", messages: { onboarding: {} }, namespace: "onboarding" } as never) as unknown as OnboardingT;
  const category = BUSINESS_CATEGORIES[0];
  assert.throws(() => categoryLabel(empty, category), /Kunci katalog onboarding hilang: catalog\.categories\./);
  assert.throws(() => typeLabel(empty, category.types[0]), /catalog\.types\./);
});
