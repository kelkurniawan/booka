import assert from "node:assert/strict";
import { test } from "node:test";
import { cancelCategory } from "./cancel";

test("cancelCategory", () => {
  const cases: [string | null, string][] = [
    ["PAYMENT_EXPIRED", "PAYMENT_EXPIRED"],
    ["DP tidak dibayar dalam batas waktu", "PAYMENT_EXPIRED"],
    ["CUSTOMER", "CUSTOMER"],
    ["Dibatalkan pelanggan", "CUSTOMER"],
    ["MERCHANT", "MERCHANT"],
    ["Dibatalkan oleh merchant", "MERCHANT"],
    ["Permintaan ditolak merchant", "REQUEST_REJECTED"],
    ["Permintaan tidak dijawab dalam batas waktu", "REQUEST_EXPIRED"],
    [null, "OTHER"],
    ["xyz", "OTHER"],
    ["constructor", "OTHER"],
  ];
  for (const [r, c] of cases) assert.equal(cancelCategory(r), c, String(r));
});
