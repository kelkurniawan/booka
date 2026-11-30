import assert from "node:assert/strict";
import test from "node:test";

import { invoiceSettingsSchema, orderingSettingsSchema, placeOrderSchema } from "./table-order";

const id = "87878787-1000-0000-0000-000000000001";
const order = {
  key: id,
  items: [{ id, qty: 2 }],
  customerName: " Tamu ",
  note: "",
  method: "CASHIER",
  expectedTotal: 1000,
};

test("pesanan valid dirapikan", () => {
  const v = placeOrderSchema.parse(order);
  assert.equal(v.customerName, "Tamu");
  assert.equal(v.note, null);
});

test("pesanan tidak valid ditolak", () => {
  for (const bad of [
    { items: [] },
    { items: [{ id, qty: 0 }] },
    { items: [{ id, qty: 51 }] },
    { items: [{ id, qty: 1.5 }] },
    { items: Array.from({ length: 31 }, () => ({ id, qty: 1 })) },
    { customerName: "  " },
    { method: "UTANG" },
    { expectedTotal: -1 },
  ]) {
    assert.equal(placeOrderSchema.safeParse({ ...order, ...bad }).success, false, JSON.stringify(bad));
  }
});

const settings = {
  enabled: true,
  payCashier: true,
  payOnline: false,
  taxEnabled: false,
  taxName: "PB1",
  taxRate: "",
  taxInclusive: false,
};

test("pengaturan pajak", () => {
  assert.equal(orderingSettingsSchema.parse(settings).taxRate, null);
  assert.equal(orderingSettingsSchema.parse({ ...settings, taxEnabled: true, taxRate: "2,5" }).taxRate, 2.5);
  assert.equal(orderingSettingsSchema.safeParse({ ...settings, taxEnabled: true }).success, false);
  assert.equal(orderingSettingsSchema.safeParse({ ...settings, taxRate: "0" }).success, false);
  assert.equal(orderingSettingsSchema.safeParse({ ...settings, taxRate: "100.5" }).success, false);
  assert.equal(orderingSettingsSchema.safeParse({ ...settings, taxRate: "10.125" }).success, false);
  assert.equal(orderingSettingsSchema.safeParse({ ...settings, payCashier: false }).success, false);
});

test("awalan invoice", () => {
  const base = { businessName: "", address: "", contact: "", taxId: "", footerNote: "", showLogo: true };
  assert.equal(invoiceSettingsSchema.parse({ ...base, numberPrefix: "wr" }).numberPrefix, "WR");
  assert.equal(invoiceSettingsSchema.safeParse({ ...base, numberPrefix: "W-1" }).success, false);
});
