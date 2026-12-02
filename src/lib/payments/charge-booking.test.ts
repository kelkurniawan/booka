import assert from "node:assert/strict";
import { test } from "node:test";

import { fakeClient } from "@/lib/testing/fake-supabase";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

import { chargeFailureMessage, findChargeProvider } from "./charge-booking";
import { SandboxBlockedError } from "./environment";

function admin(connections: { provider: string; environment: string }[], active: string | null = null, demoRole: string | null = null) {
  const { client } = fakeClient({
    merchants: { data: { active_payment_provider: active, demo_role: demoRole } },
    payment_connections: { data: connections },
  });
  return client as unknown as SupabaseClient<Database>;
}

test("findChargeProvider: koneksi SANDBOX saat live dianggap tidak ada (null)", async () => {
  assert.equal(await findChargeProvider(admin([{ provider: "MIDTRANS", environment: "SANDBOX" }]), "m1", true), null);
});

test("findChargeProvider: koneksi SANDBOX luar produksi tetap dipakai", async () => {
  assert.equal(await findChargeProvider(admin([{ provider: "MIDTRANS", environment: "SANDBOX" }]), "m1", false), "MIDTRANS");
});

test("findChargeProvider: saat live, koneksi produksi lain dipilih walau sandbox dipilih eksplisit", async () => {
  const c = admin(
    [
      { provider: "MIDTRANS", environment: "SANDBOX" },
      { provider: "XENDIT", environment: "PRODUCTION" },
    ],
    "MIDTRANS",
  );
  assert.equal(await findChargeProvider(c, "m1", true), "XENDIT");
});

test("chargeFailureMessage: SandboxBlockedError memakai pesan BK108", () => {
  const message = chargeFailureMessage(new SandboxBlockedError());
  assert.match(message, /hubungi merchant/);
  // Istilah teknis tidak bocor ke pelanggan.
  assert.doesNotMatch(message, /sandbox|kunci/i);
});

test("findChargeProvider: di produksi merchant DEMO dengan koneksi SANDBOX mendapat provider, merchant biasa tidak", async (t) => {
  const saved = { v: process.env.VERCEL_ENV, a: process.env.ALLOW_SANDBOX_PAYMENTS };
  t.after(() => {
    if (saved.v === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = saved.v;
    if (saved.a === undefined) delete process.env.ALLOW_SANDBOX_PAYMENTS; else process.env.ALLOW_SANDBOX_PAYMENTS = saved.a;
  });
  process.env.VERCEL_ENV = "production";
  delete process.env.ALLOW_SANDBOX_PAYMENTS;
  const sandbox = [{ provider: "MIDTRANS", environment: "SANDBOX" }];
  assert.equal(await findChargeProvider(admin(sandbox, null, "DEMO"), "m1"), "MIDTRANS");
  assert.equal(await findChargeProvider(admin(sandbox, null, "OWNER"), "m1"), "MIDTRANS");
  assert.equal(await findChargeProvider(admin(sandbox, null, null), "m1"), null);
});
