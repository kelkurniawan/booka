import assert from "node:assert/strict";
import { test } from "node:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import { fakeClient } from "@/lib/testing/fake-supabase";
import type { Database } from "@/types/database";

import { merchantIsDemo } from "./role";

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
