import assert from "node:assert/strict";
import { test } from "node:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

import { sitemapUsernames } from "./sitemap-merchants";

test("sitemapUsernames: hanya merchant bukan demo dengan layanan aktif, tanpa username kosong", async () => {
  const filters: [string, unknown][] = [];
  const chain: Record<string, unknown> = {
    select: () => chain,
    not: () => chain,
    eq: (col: string, val: unknown) => (filters.push([col, val]), chain),
    limit: () => Promise.resolve({ data: [{ username: "budi" }, { username: null }], error: null }),
  };
  const client = { from: () => chain } as unknown as SupabaseClient<Database>;
  assert.deepEqual(await sitemapUsernames(client), ["budi"]);
  assert.deepEqual(filters, [
    ["is_demo", false],
    ["services.is_active", true],
  ]);
});

test("sitemapUsernames: galat query dilempar", async () => {
  const chain: Record<string, unknown> = {
    select: () => chain,
    not: () => chain,
    eq: () => chain,
    limit: () => Promise.resolve({ data: null, error: new Error("x") }),
  };
  const client = { from: () => chain } as unknown as SupabaseClient<Database>;
  await assert.rejects(sitemapUsernames(client), /x/);
});
