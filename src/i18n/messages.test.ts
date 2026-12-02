import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { LOCALES } from "./locales";
import { loadMessages, MERCHANT_NAMESPACES } from "./messages";

/** Pasangan [kunci bertitik, nilai] untuk setiap daun katalog. */
const leaves = (v: unknown, prefix = ""): [string, unknown][] =>
  v !== null && typeof v === "object"
    ? Object.entries(v).flatMap(([k, child]) => leaves(child, `${prefix}${k}.`))
    : [[prefix.slice(0, -1), v]];

test("semua berkas katalog berisi JSON valid", () => {
  for (const dir of readdirSync("messages", { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const file of readdirSync(join("messages", dir.name)).filter((f) => f.endsWith(".json"))) {
      const path = join("messages", dir.name, file);
      assert.doesNotThrow(() => JSON.parse(readFileSync(path, "utf8")), path);
    }
  }
});

test("setiap namespace merchant punya kunci identik di keempat bahasa, tanpa teks kosong", async () => {
  for (const namespace of MERCHANT_NAMESPACES) {
    const expected = leaves(await loadMessages("id", [namespace])).map(([key]) => key).sort();
    assert.ok(expected.length > 0, namespace);
    for (const locale of LOCALES) {
      const entries = leaves(await loadMessages(locale, [namespace]));
      assert.deepEqual(entries.map(([key]) => key).sort(), expected, `${locale}/${namespace}`);
      for (const [key, value] of entries) {
        assert.ok(typeof value === "string" && value.trim() !== "", `${locale}/${namespace}: ${key}`);
      }
    }
  }
});

test("loadMessages mengelompokkan per namespace", async () => {
  const messages = await loadMessages("en", ["common"]);
  assert.deepEqual(Object.keys(messages), ["common"]);
});
