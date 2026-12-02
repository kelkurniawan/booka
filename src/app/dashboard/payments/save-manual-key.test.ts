// Tes aturan sandbox (BK108) per merchant di saveManualKey, tanpa Supabase sungguhan.
import assert from "node:assert/strict";
import { before, test } from "node:test";

import { createTranslator } from "use-intl/core";

import { idMessages } from "../../../../messages/id";

import type * as Mod from "./save-manual-key";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "anon";

let handleSaveManualKey: typeof Mod.handleSaveManualKey;
before(async () => {
  ({ handleSaveManualKey } = await import("./save-manual-key"));
});

function setup(isDemo: boolean, env: Record<string, string | undefined>) {
  const upserts: unknown[] = [];
  const stored: unknown[] = [];
  const admin = {
    from: () => ({
      upsert: async (row: unknown) => (upserts.push(row), { error: null }),
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
  };
  // Pesan galat dibaca dari katalog id (use-intl/core, karena next-intl gagal di bawah kondisi react-server).
  const t = createTranslator({ locale: "id", messages: idMessages, namespace: "payments.actions" });
  const deps = {
    t: (key: string) => t(key as never),
    getUser: async () => ({ id: "m1" }),
    createAdminClient: () => admin,
    isDemoMerchant: async (id: string) => isDemo && id === "m1",
    storeCredential: async (arg: unknown) => void stored.push(arg),
    redirectToLogin: () => { throw new Error("tidak boleh"); },
    revalidate: () => {},
    env,
  } as unknown as Parameters<typeof handleSaveManualKey>[1];
  return { deps, upserts, stored };
}

const form = () => {
  const f = new FormData();
  f.set("provider", "MIDTRANS");
  f.set("serverKey", "SB-Mid-server-abcdefghij");
  f.set("environment", "SANDBOX");
  return f;
};

test("produksi: merchant biasa menyimpan kunci sandbox -> BK108, tidak ada yang disimpan", async () => {
  const s = setup(false, { VERCEL_ENV: "production" });
  const r = await handleSaveManualKey(form(), s.deps);
  assert.equal(r.status, "error");
  assert.match(r.message ?? "", /Kunci uji \(sandbox\)/);
  assert.equal(s.upserts.length, 0);
  assert.equal(s.stored.length, 0);
});

test("produksi: merchant demo menyimpan kunci sandbox -> tersimpan", async () => {
  const s = setup(true, { VERCEL_ENV: "production" });
  const r = await handleSaveManualKey(form(), s.deps);
  assert.equal(r.status, "success");
  assert.equal(s.upserts.length, 1);
  assert.equal(s.stored.length, 1);
});

test("galat validasi bidang diterjemahkan lewat dependensi v; tanpa v tetap teks Indonesia", async () => {
  const bad = () => {
    const f = new FormData();
    f.set("provider", "MIDTRANS");
    f.set("serverKey", "x");
    f.set("environment", "SANDBOX");
    return f;
  };
  const s = setup(false, {});
  const plain = await handleSaveManualKey(bad(), s.deps);
  assert.equal(plain.fieldErrors?.serverKey, "Server Key terlalu pendek. Periksa lagi dari dashboard provider Anda");
  const translated = await handleSaveManualKey(bad(), { ...s.deps, v: (m: string) => `[${m}]` });
  assert.equal(translated.fieldErrors?.serverKey, "[Server Key terlalu pendek. Periksa lagi dari dashboard provider Anda]");
  assert.equal(s.upserts.length, 0);
});
