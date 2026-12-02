import assert from "node:assert/strict";
import { test } from "node:test";

import { tableOrderBody } from "./client-request";
import { taxLabel } from "./totals";

test("body pesanan meja memuat locale halaman dan kunci", () => {
  const body = JSON.parse(
    tableOrderBody(
      { items: [], customerName: "Ani", note: "", method: "CASHIER", expectedTotal: 0, locale: "en" },
      "k1",
    ),
  );
  assert.equal(body.locale, "en");
  assert.equal(body.key, "k1");
});

test("taxLabel: id tidak berubah, en memakai awalan dan angka en", () => {
  assert.equal(taxLabel("PPN", 2.5, true), "Termasuk PPN 2,5%");
  assert.equal(taxLabel("PPN", 2.5, true, "en", "Incl."), "Incl. PPN 2.5%");
  assert.equal(taxLabel("PB1", "10.00", false, "en"), "PB1 10%");
});
