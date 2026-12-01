// Tes handler GET /api/username-check: batas laju dan galat RPC gagal tertutup (temuan L4).
import assert from "node:assert/strict";
import { before, test } from "node:test";

import type { handleUsernameCheck as HandleUsernameCheck } from "./route";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "test-anon-key-unit-test";
process.env.TOKEN_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");

let handleUsernameCheck: typeof HandleUsernameCheck;
before(async () => {
  ({ handleUsernameCheck } = await import("./route"));
});

const get = (u: string) =>
  new Request(`http://localhost/api/username-check?u=${u}`, { headers: { "x-forwarded-for": "203.0.113.5" } });

test("RPC sukses: status dari RPC diteruskan, IP dikirim sebagai hash", async () => {
  let args: { p_username: string; p_ip_hash: string } | null = null;
  const r = await handleUsernameCheck(get("studio-baru"), async (a) => {
    args = a;
    return { data: "available", error: null };
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, "available");
  assert.equal(args!.p_username, "studio-baru");
  assert.match(args!.p_ip_hash, /^[0-9a-f]{64}$/);
});

test("batas laju menolak (RPC mengembalikan rate_limited) -> 429", async () => {
  const r = await handleUsernameCheck(get("studio-baru"), async () => ({ data: "rate_limited", error: null }));
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), {
    status: "rate_limited",
    message: "Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.",
  });
});

test("RPC error (koneksi, PGRST, tabel batas laju gangguan) -> 503 error tanpa jawaban ketersediaan", async () => {
  const original = console.error;
  console.error = () => {};
  try {
    for (const code of ["57014", "PGRST301", undefined]) {
      const r = await handleUsernameCheck(get("studio-baru"), async () => ({ data: null, error: { code } }));
      assert.equal(r.status, 503);
      assert.deepEqual(await r.json(), {
        status: "error",
        message: "Ketersediaan belum bisa dicek. Anda tetap bisa lanjut, kami cek lagi saat pendaftaran.",
      });
    }
  } finally {
    console.error = original;
  }
});

test("username tidak valid tidak menyentuh RPC", async () => {
  let called = false;
  const r = await handleUsernameCheck(get("A"), async () => {
    called = true;
    return { data: "available", error: null };
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, "invalid");
  assert.equal(called, false);
});
