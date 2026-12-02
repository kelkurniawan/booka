import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createTranslator } from "use-intl/core";

import { idMessages } from "../../messages/id";
import { MERCHANT_NAMESPACES } from "./messages";

/**
 * `{x, plural, other {#}}` memformat angka dengan pemisah ribuan (1000 menjadi 1.000), padahal teks
 * lama mencetak angka mentah. id, zh, dan ja tidak punya bentuk jamak, jadi pakai `{x}` polos.
 */
test("id, zh, dan ja tidak memakai plural satu-bentuk yang mengelompokkan digit", () => {
  const found: string[] = [];
  for (const locale of ["id", "zh", "ja"]) {
    for (const ns of MERCHANT_NAMESPACES) {
      const text = readFileSync(`messages/${locale}/${ns}.json`, "utf8");
      if (/plural,\s*other\s*\{/.test(text)) found.push(`${locale}/${ns}`);
    }
  }
  assert.deepEqual(found, []);
});

test("angka besar tercetak mentah di id", () => {
  const t = createTranslator({ locale: "id", messages: idMessages, namespace: "promo.voucherList" });
  assert.match(t("monthStats", { amount: "Rp1.000", count: 1000 }), /dari 1000 booking/);
});
