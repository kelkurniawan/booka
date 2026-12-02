import assert from "node:assert/strict";
import { test } from "node:test";

import { fakeClient } from "@/lib/testing/fake-supabase";

import { readMerchantLocale } from "./merchant-locale";

const read = (data: unknown, userId: string | null = "u1", error?: unknown) =>
  readMerchantLocale(fakeClient({ merchants: { data, error } }).client as never, userId);

test("tanpa sesi: null tanpa query", async () => {
  assert.equal(await read({ locale: "en" }, null), null);
});
test("tanpa baris merchant: null", async () => {
  assert.equal(await read(null), null);
});
test("locale null atau tidak dikenal: null", async () => {
  assert.equal(await read({ locale: null }), null);
  assert.equal(await read({ locale: "fr" }), null);
});
test("query gagal: null, tidak melempar", async () => {
  assert.equal(await read(null, "u1", { code: "X" }), null);
});
test("locale valid dikembalikan", async () => {
  assert.equal(await read({ locale: "zh" }), "zh");
});
