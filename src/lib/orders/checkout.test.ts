// Tes aturan sandbox (BK108) per merchant di startOrderCheckout.
import assert from "node:assert/strict";
import { before, test } from "node:test";

import { fakeClient } from "@/lib/testing/fake-supabase";

import type * as Mod from "./checkout";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "anon";
process.env.NEXT_PUBLIC_APP_URL ??= "https://marky.test";

let startOrderCheckout: typeof Mod.startOrderCheckout;
before(async () => {
  ({ startOrderCheckout } = await import("./checkout"));
});

function setup(isDemo: boolean) {
  const checkouts: unknown[] = [];
  const f = fakeClient(
    {
      orders: { data: { merchant_id: "m1", code: "A1", table_label: "Meja 1" } },
      order_payments: { data: null },
      payment_connections: { data: null },
    },
    {
      start_order_payment: () => ({
        data: [{ payment_id: "p1", reference: "ref-1", amount: 50000, expires_at: "2030-01-01T00:15:00.000Z", checkout_url: null }],
      }),
    },
  );
  const deps = {
    createAdminClient: () => f.client,
    findProvider: async () => "MIDTRANS",
    loadMerchantCredential: async () => ({ environment: "SANDBOX", credential: "SB-Mid-server-x", webhookToken: null }),
    getAdapter: () => ({
      createCheckout: async (p: unknown) => (checkouts.push(p), { checkoutUrl: "https://pay.test/x", transactionId: "t1" }),
    }),
    isDemoMerchant: async (id: string) => isDemo && id === "m1",
    env: { VERCEL_ENV: "production" },
  } as unknown as Parameters<typeof startOrderCheckout>[1];
  return { deps, checkouts };
}

test("produksi + kredensial SANDBOX: merchant biasa ditolak (BK108) tanpa createCheckout", async (t) => {
  t.mock.method(console, "error", () => {});
  const s = setup(false);
  const r = await startOrderCheckout("tok", s.deps);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.message : "", /belum bisa menerima pembayaran/);
  assert.equal(s.checkouts.length, 0);
});

test("produksi + kredensial SANDBOX: merchant demo mendapat tautan bayar", async () => {
  const s = setup(true);
  const r = await startOrderCheckout("tok", s.deps);
  assert.deepEqual(r, { ok: true, url: "https://pay.test/x" });
  assert.equal(s.checkouts.length, 1);
});
