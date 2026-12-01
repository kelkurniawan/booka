import assert from "node:assert/strict";
import test from "node:test";

import { checkoutTtlSeconds, expireOrderCheckouts, type ExpireDeps } from "./expire-checkouts";

type Row = { provider: "MIDTRANS" | "XENDIT"; reference: string; gateway_transaction_id: string | null };

function setup(rows: Row[], cancel: () => Promise<"CANCELLED" | "UNSUPPORTED"> = async () => "CANCELLED") {
  const filters: Record<string, unknown> = {};
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.eq = (k: string, v: unknown) => ((filters[k] = v), q);
  q.then = (res: (v: unknown) => void) => res({ data: rows, error: null });
  const admin = { from: () => q } as unknown as Parameters<typeof expireOrderCheckouts>[0];
  const calls: unknown[] = [];
  const deps: ExpireDeps = {
    loadCredential: async () => ({ environment: "SANDBOX", credential: "k", webhookToken: null }),
    adapterFor: () => ({
      cancelCharge: async (p) => {
        calls.push(p);
        return cancel();
      },
    }),
  };
  return { admin, deps, calls, filters };
}
const row: Row = { provider: "MIDTRANS", reference: "ord_x_1", gateway_transaction_id: "t1" };

test("hanya baris PENDING GATEWAY milik merchant dan pesanan itu yang dimuat", async () => {
  const s = setup([row]);
  await expireOrderCheckouts(s.admin, "m1", "o1", async () => ({ error: null }), s.deps);
  assert.deepEqual(s.filters, { merchant_id: "m1", order_id: "o1", status: "PENDING", source: "GATEWAY" });
  assert.equal(s.calls.length, 1);
  assert.equal((s.calls[0] as { method: string }).method, "card");
});

test("RPC gagal: tidak ada yang dibatalkan di gateway", async () => {
  const s = setup([row]);
  const err = { code: "BK096", message: "x" };
  const out = await expireOrderCheckouts(s.admin, "m1", "o1", async () => ({ error: err }), s.deps);
  assert.equal(out, err);
  assert.equal(s.calls.length, 0);
});

test("gateway melempar: aksi kasir tetap sukses dan baris berikutnya tetap dicoba", async () => {
  let n = 0;
  const s = setup([row, { ...row, reference: "ord_x_2" }], async () => {
    if (n++ === 0) throw new Error("5xx");
    return "CANCELLED";
  });
  const out = await expireOrderCheckouts(s.admin, "m1", "o1", async () => ({ error: null }), s.deps);
  assert.equal(out, null);
  assert.equal(s.calls.length, 2);
});

test("checkoutTtlSeconds meneruskan 90 detik apa adanya, tanpa dinaikkan ke 60+", () => {
  const now = Date.parse("2026-12-02T10:00:00Z");
  assert.equal(checkoutTtlSeconds("2026-12-02T10:01:30Z", now), 90);
  assert.equal(checkoutTtlSeconds("2026-12-02T10:00:30Z", now), 30);
});
