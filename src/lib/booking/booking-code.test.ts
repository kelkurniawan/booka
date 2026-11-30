import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { codeToIdRange } from "./booking-code";
import { bookingCode } from "./customer-manage";

test("kode valid jadi rentang id", () => {
  const range = { gte: "7f3a2100-0000-0000-0000-000000000000", lte: "7f3a21ff-ffff-ffff-ffff-ffffffffffff" };
  for (const s of ["BK-7F3A21", "bk7f3a21", "bk 7f3a21", "7f3a21"]) assert.deepEqual(codeToIdRange(s), range);
});

test("kode tidak valid jadi null", () => {
  for (const s of ["BK-XYZ123", "7f3a2", "Rina"]) assert.equal(codeToIdRange(s), null);
});

test("rentang memuat id asalnya", () => {
  for (let i = 0; i < 3; i++) {
    const id = randomUUID();
    const r = codeToIdRange(bookingCode(id));
    assert.ok(r && id >= r.gte && id <= r.lte);
  }
});
