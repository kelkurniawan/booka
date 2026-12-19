import assert from "node:assert/strict";
import { test } from "node:test";

import { writeProfile } from "./write-profile";

type Err = { code: string } | null;

/** Klien palsu tanpa `upsert`: memanggilnya lagi langsung melempar. */
function fake(opts: { row: boolean; updateError?: Err; insertError?: Err }) {
  const calls: [string, Record<string, unknown>][] = [];
  const table = {
    update(values: Record<string, unknown>) {
      calls.push(["update", values]);
      const result = { data: opts.row ? { merchant_id: "m1" } : null, error: opts.updateError ?? null };
      return { eq: () => ({ select: () => ({ maybeSingle: async () => result }) }) };
    },
    insert: async (values: Record<string, unknown>) => {
      calls.push(["insert", values]);
      return { error: opts.insertError ?? null };
    },
  };
  return { client: { from: () => table } as never, calls };
}

const patch = { business_category: "KECANTIKAN", business_type_slug: null } as const;

test("baris sudah ada: hanya update, tanpa merchant_id", async () => {
  const { client, calls } = fake({ row: true });
  assert.equal(await writeProfile(client, "m1", patch), null);
  assert.deepEqual(calls, [["update", patch]]);
});

test("baris belum ada: dibuat dengan merchant_id", async () => {
  const { client, calls } = fake({ row: false });
  assert.equal(await writeProfile(client, "m1", patch), null);
  assert.deepEqual(calls[1], ["insert", { merchant_id: "m1", ...patch }]);
});

test("galat update dan insert diteruskan", async () => {
  const denied = { code: "42501" };
  const a = fake({ row: false, updateError: denied });
  assert.equal(await writeProfile(a.client, "m1", patch), denied);
  assert.equal(a.calls.length, 1);
  const b = fake({ row: false, insertError: denied });
  assert.equal(await writeProfile(b.client, "m1", patch), denied);
});
