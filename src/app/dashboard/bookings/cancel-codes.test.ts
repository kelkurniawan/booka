import assert from "node:assert/strict";
import { test } from "node:test";

import { CANCEL_CODE_WARNING, cancelGatewayCodes, type GatewayCode } from "./cancel-codes";

const code = (reference: string): GatewayCode => ({ reference, gateway_txn: `t-${reference}`, method: "qris", provider: "MIDTRANS" });

test("cancelGatewayCodes: semua dibatalkan -> tanpa peringatan", async () => {
  const seen: string[] = [];
  const warning = await cancelGatewayCodes([code("a"), code("b")], async (c) => {
    seen.push(c.reference);
    return "CANCELLED";
  });
  assert.equal(warning, null);
  assert.deepEqual(seen, ["a", "b"]);
});

test("cancelGatewayCodes: tanpa baris -> tanpa peringatan", async () => {
  assert.equal(await cancelGatewayCodes([], async () => "CANCELLED"), null);
});

test("cancelGatewayCodes: UNSUPPORTED memberi peringatan, sisanya tetap dicoba", async () => {
  const seen: string[] = [];
  const warning = await cancelGatewayCodes([code("a"), code("b")], async (c) => {
    seen.push(c.reference);
    return c.reference === "a" ? "UNSUPPORTED" : "CANCELLED";
  });
  assert.equal(warning, CANCEL_CODE_WARNING);
  assert.deepEqual(seen, ["a", "b"]);
});

test("cancelGatewayCodes: gagal (melempar) memberi peringatan dan tidak melempar", async () => {
  const warning = await cancelGatewayCodes([code("a")], async () => {
    throw new Error("timeout");
  });
  assert.equal(warning, CANCEL_CODE_WARNING);
});

test("peringatan sesuai teks yang disepakati", () => {
  assert.equal(
    CANCEL_CODE_WARNING,
    "Kode bayar pelanggan masih bisa dipakai sampai kedaluwarsa. Bila pelanggan terlanjur membayar, booking ditandai Kembalikan dana.",
  );
});
