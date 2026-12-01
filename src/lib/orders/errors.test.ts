import assert from "node:assert/strict";
import test from "node:test";

import { GENERIC_ORDER_ERROR, mapOrderError } from "./errors";

test("kode dikenal punya status dan pesan sendiri", () => {
  assert.equal(mapOrderError("BK099").status, 404);
  assert.match(mapOrderError("BK095").message, /berubah/);
});

test("kode tak dikenal jatuh ke pesan umum", () => {
  assert.equal(mapOrderError("23505"), GENERIC_ORDER_ERROR);
  assert.equal(mapOrderError(undefined), GENERIC_ORDER_ERROR);
});

test("kode Postgres mentah tidak pernah jadi kode balasan", () => {
  assert.equal(mapOrderError("22P05").code, "ORDER_FAILED");
  assert.equal(mapOrderError("BK091").code, "BK091");
});

test("55P03 (lock_timeout) -> 503 BUSY, bukan pesan umum", () => {
  assert.deepEqual(mapOrderError("55P03"), {
    code: "BUSY",
    status: 503,
    message: "Sedang ramai, coba lagi sebentar.",
  });
  assert.notEqual(mapOrderError("57014").code, "BUSY");
});

test("BK111 (pembayaran sedang disiapkan) -> 409", () => {
  assert.deepEqual(mapOrderError("BK111"), {
    code: "BK111",
    status: 409,
    message: "Pembayaran sedang disiapkan, coba lagi sebentar.",
  });
});
