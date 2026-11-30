import assert from "node:assert/strict";
import test from "node:test";

import { orderTotals, taxFromSettings, taxLabel } from "./totals";

const tax = (rate: number, inclusive: boolean) => ({ name: "PB1", rate, inclusive });

test("tabel kasus pajak sama dengan SQL order_tax", () => {
  assert.deepEqual(orderTotals(85000, null), { tax: 0, total: 85000 });
  assert.deepEqual(orderTotals(85000, tax(10, false)), { tax: 8500, total: 93500 });
  assert.deepEqual(orderTotals(85000, tax(10, true)), { tax: 7727, total: 85000 });
  assert.deepEqual(orderTotals(5, tax(10, false)), { tax: 1, total: 6 });
});

test("pembulatan setengah ke atas tahan galat floating point", () => {
  // 1.005 persen dari 1000 tidak mungkin (dua desimal); 0,35% dari 1000 = 3,5 -> 4
  assert.equal(orderTotals(1000, tax(0.35, false)).tax, 4);
  assert.equal(orderTotals(10000, tax(11, true)).tax, 991);
});

test("pajak mati atau tanpa tarif menjadi null", () => {
  const row = { order_tax_enabled: false, order_tax_name: "PB1", order_tax_rate: 10, order_tax_inclusive: false };
  assert.equal(taxFromSettings(row), null);
  assert.equal(taxFromSettings({ ...row, order_tax_enabled: true, order_tax_rate: null }), null);
  assert.deepEqual(taxFromSettings({ ...row, order_tax_enabled: true, order_tax_rate: "10.00" }), tax(10, false));
});

test("label pajak", () => {
  assert.equal(taxLabel("PB1", "10.00", false), "PB1 10%");
  assert.equal(taxLabel("PPN", 2.5, true), "Termasuk PPN 2,5%");
});
