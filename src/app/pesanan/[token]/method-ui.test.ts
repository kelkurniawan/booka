import assert from "node:assert/strict";
import { test } from "node:test";

import { isSafeLink, shouldAutoStartQris } from "./method-ui";

test("isSafeLink: skema aplikasi dan https lolos, skrip ditolak", () => {
  assert.equal(isSafeLink("gojek://gopay/merchanttransfer?tref=1"), true);
  assert.equal(isSafeLink("https://app.sandbox.midtrans.com/x"), true);
  assert.equal(isSafeLink("javascript:alert(1)"), false);
  assert.equal(isSafeLink("JavaScript:alert(1)"), false);
  assert.equal(isSafeLink("data:text/html,x"), false);
  assert.equal(isSafeLink(null), false);
  assert.equal(isSafeLink("//evil.com"), false);
});

test("isSafeLink webOnly: hanya http(s)", () => {
  assert.equal(isSafeLink("https://x.test", { webOnly: true }), true);
  assert.equal(isSafeLink("gojek://x", { webOnly: true }), false);
});

test("shouldAutoStartQris: hanya booking biasa tanpa kode, bukan permintaan yang disetujui", () => {
  assert.equal(shouldAutoStartQris(["qris"], false, "FULL"), true);
  assert.equal(shouldAutoStartQris(["qris"], false, "DEPOSIT"), true);
  assert.equal(shouldAutoStartQris(["qris"], false, "REQUEST"), false);
  assert.equal(shouldAutoStartQris(["qris"], true, "FULL"), false);
  assert.equal(shouldAutoStartQris(["qris", "va_bca"], false, "FULL"), false);
});
