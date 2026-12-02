import assert from "node:assert/strict";
import { test } from "node:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import { fakeClient } from "@/lib/testing/fake-supabase";
import type { Database } from "@/types/database";

import { demoAccountGuard, merchantIsDemo } from "./role";

const admin = (res: { data: unknown; error?: unknown }) =>
  fakeClient({ merchants: res }).client as unknown as SupabaseClient<Database>;

test("merchantIsDemo: OWNER dan DEMO true, null false", async () => {
  assert.equal(await merchantIsDemo(admin({ data: { demo_role: "DEMO" } }), "m1"), true);
  assert.equal(await merchantIsDemo(admin({ data: { demo_role: "OWNER" } }), "m1"), true);
  assert.equal(await merchantIsDemo(admin({ data: { demo_role: null } }), "m1"), false);
});

test("merchantIsDemo: galat query atau baris tidak ada gagal tertutup (false)", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal(await merchantIsDemo(admin({ data: null, error: { message: "boom" } }), "m1"), false);
  assert.equal(await merchantIsDemo(admin({ data: null }), "m1"), false);
});

test("demoAccountGuard: sesi DEMO ditolak BK118 untuk kata sandi dan username baru", async () => {
  const demo = admin({ data: { demo_role: "DEMO", username: "demo-salon" } });
  assert.equal(await demoAccountGuard(demo, "m1"), "BK118");
  assert.equal(await demoAccountGuard(demo, "m1", "salon-saya"), "BK118");
});

test("demoAccountGuard: DEMO dengan username sama, OWNER, merchant biasa, atau tanpa baris boleh", async () => {
  assert.equal(await demoAccountGuard(admin({ data: { demo_role: "DEMO", username: "demo-salon" } }), "m1", "demo-salon"), null);
  assert.equal(await demoAccountGuard(admin({ data: { demo_role: "OWNER", username: "pemilik" } }), "m1"), null);
  assert.equal(await demoAccountGuard(admin({ data: { demo_role: null, username: "salon" } }), "m1", "salon-baru"), null);
  assert.equal(await demoAccountGuard(admin({ data: null }), "m1"), null);
});

test("demoAccountGuard: galat baca → read_failed (pemanggil menampilkan galat umum)", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal(await demoAccountGuard(admin({ data: null, error: { message: "boom" } }), "m1"), "read_failed");
});
