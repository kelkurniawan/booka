import assert from "node:assert/strict";
import { test } from "node:test";

import { fakeClient } from "@/lib/testing/fake-supabase";

import { writeLocale } from "./save-locale";

test("bahasa asing ditolak, tanpa update", async () => {
  const { client, updates } = fakeClient({ merchants: { data: null } });
  assert.deepEqual(await writeLocale(client as never, "u1", "fr"), { ok: false, message: "Bahasa tidak dikenal." });
  assert.equal(updates.length, 0);
});
test("bahasa valid tersimpan ke merchants", async () => {
  const { client, updates } = fakeClient({ merchants: { data: null } });
  assert.deepEqual(await writeLocale(client as never, "u1", "ja"), { ok: true });
  assert.deepEqual(updates, [{ table: "merchants", values: { locale: "ja" } }]);
});
test("galat database dipetakan ke pesan Indonesia", async () => {
  const { client } = fakeClient({ merchants: { data: null, error: { code: "42501", message: "raw pg" } } });
  assert.deepEqual(await writeLocale(client as never, "u1", "en"), { ok: false, message: "Gagal menyimpan. Coba lagi." });
});
