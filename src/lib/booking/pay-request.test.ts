import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentHoldUntil } from "./pay-request";

const now = Date.parse("2026-11-20T08:00:00Z");

test("paymentHoldUntil memendekkan ke 15 menit, tidak pernah memperpanjang", () => {
  assert.equal(paymentHoldUntil("2026-11-21T08:00:00Z", now), "2026-11-20T08:15:00.000Z");
  assert.equal(paymentHoldUntil("2026-11-20T08:05:00Z", now), "2026-11-20T08:05:00.000Z");
});
