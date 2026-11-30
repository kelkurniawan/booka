import assert from "node:assert/strict";
import test from "node:test";

import { channelLabel, isAwaitingPayment, nextStatus } from "./status";

const order = (status: "PLACED" | "PREPARING" | "READY" | "COMPLETED" | "CANCELLED", paid: boolean, online = false) => ({
  status,
  payment_state: paid ? ("PAID" as const) : ("UNPAID" as const),
  payment_method: online ? ("ONLINE" as const) : ("CASHIER" as const),
});

test("kasir belum lunas boleh diproses, online belum lunas tidak", () => {
  assert.equal(nextStatus(order("PLACED", false)), "PREPARING");
  assert.equal(nextStatus(order("PLACED", false, true)), null);
  assert.equal(nextStatus(order("PLACED", true, true)), "PREPARING");
  assert.equal(isAwaitingPayment(order("PLACED", false, true)), true);
  assert.equal(isAwaitingPayment(order("PLACED", false)), false);
});

test("selesai hanya setelah lunas, status akhir tidak maju", () => {
  assert.equal(nextStatus(order("PREPARING", false)), "READY");
  assert.equal(nextStatus(order("READY", false)), null);
  assert.equal(nextStatus(order("READY", true)), "COMPLETED");
  assert.equal(nextStatus(order("COMPLETED", true)), null);
  assert.equal(nextStatus(order("CANCELLED", false)), null);
});

test("label kanal bayar", () => {
  assert.equal(channelLabel("QRIS_KASIR"), "QRIS kasir");
  assert.equal(channelLabel("bank_transfer"), "BANK TRANSFER");
  assert.equal(channelLabel(null), "-");
});
