// hashClientIp memakai IP_HASH_SALT bila diisi (temuan I5). File terpisah
// karena serverEnv() di-cache per proses; node:test menjalankan tiap file di
// proses sendiri.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "test-anon-key-unit-test";
process.env.TOKEN_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.IP_HASH_SALT = "garam-ip-khusus-uji-0123456789";

test("hashClientIp: IP_HASH_SALT menggantikan TOKEN_ENCRYPTION_KEY sebagai garam", async () => {
  const { hashClientIp } = await import("./rate-limit");
  const want = createHash("sha256").update("203.0.113.5:garam-ip-khusus-uji-0123456789").digest("hex");
  assert.equal(hashClientIp("203.0.113.5"), want);
});
