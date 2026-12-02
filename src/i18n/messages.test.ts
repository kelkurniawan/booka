import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { LOCALES, VISITOR_LOCALES } from "./locales";
import { loadMessages, MERCHANT_NAMESPACES, VISITOR_NAMESPACES } from "./messages";

/** Pasangan [kunci bertitik, nilai] untuk setiap daun katalog. */
const leaves = (v: unknown, prefix = ""): [string, unknown][] =>
  v !== null && typeof v === "object"
    ? Object.entries(v).flatMap(([k, child]) => leaves(child, `${prefix}${k}.`))
    : [[prefix.slice(0, -1), v]];

/**
 * Nama argumen ICU dalam satu teks, misal {name} atau {count, plural, ...}. Cabang plural/select
 * yang isinya satu kata tanpa `#` (one {booking}) ikut terbaca sebagai argumen, jadi tulis cabang
 * dengan `#` atau lebih dari satu kata.
 */
const argumentNames = (text: unknown) =>
  [...new Set([...String(text).matchAll(/\{\s*(\w+)\s*[,}]/g)].map((m) => m[1]))].sort().join(", ");

/** Kunci yang argumen ICU-nya berbeda dari katalog acuan. */
function argumentMismatches(reference: unknown, other: unknown): string[] {
  const otherArgs = new Map(leaves(other).map(([key, value]) => [key, argumentNames(value)]));
  return leaves(reference).flatMap(([key, value]) => {
    const expected = argumentNames(value);
    const actual = otherArgs.get(key) ?? "";
    return expected === actual ? [] : [`${key}: {${expected}} vs {${actual}}`];
  });
}

test("semua berkas katalog berisi JSON valid", () => {
  for (const dir of readdirSync("messages", { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const file of readdirSync(join("messages", dir.name)).filter((f) => f.endsWith(".json"))) {
      const path = join("messages", dir.name, file);
      assert.doesNotThrow(() => JSON.parse(readFileSync(path, "utf8")), path);
    }
  }
});

test("setiap namespace merchant punya kunci dan argumen identik di keempat bahasa, tanpa teks kosong", async () => {
  for (const namespace of MERCHANT_NAMESPACES) {
    const reference = await loadMessages("id", [namespace]);
    const expected = leaves(reference).map(([key]) => key).sort();
    assert.ok(expected.length > 0, namespace);
    for (const locale of LOCALES) {
      const catalog = await loadMessages(locale, [namespace]);
      const entries = leaves(catalog);
      assert.deepEqual(entries.map(([key]) => key).sort(), expected, `${locale}/${namespace}`);
      for (const [key, value] of entries) {
        assert.ok(typeof value === "string" && value.trim() !== "", `${locale}/${namespace}: ${key}`);
      }
      assert.deepEqual(argumentMismatches(reference, catalog), [], `${locale}/${namespace}`);
    }
  }
});

test("setiap namespace pengunjung punya kunci dan argumen identik di id dan en, tanpa zh dan ja", async () => {
  assert.ok(VISITOR_NAMESPACES.length > 0);
  for (const namespace of VISITOR_NAMESPACES) {
    const reference = await loadMessages("id", [namespace]);
    const expected = leaves(reference).map(([key]) => key).sort();
    assert.ok(expected.length > 0, namespace);
    for (const locale of VISITOR_LOCALES) {
      const catalog = await loadMessages(locale, [namespace]);
      const entries = leaves(catalog);
      assert.deepEqual(entries.map(([key]) => key).sort(), expected, `${locale}/${namespace}`);
      for (const [key, value] of entries) {
        assert.ok(typeof value === "string" && value.trim() !== "", `${locale}/${namespace}: ${key}`);
      }
      assert.deepEqual(argumentMismatches(reference, catalog), [], `${locale}/${namespace}`);
    }
    // Halaman pengunjung hanya id/en: berkas zh/ja akan jadi terjemahan yang tidak pernah tampil.
    for (const locale of LOCALES.filter((l) => !(VISITOR_LOCALES as readonly string[]).includes(l))) {
      assert.equal(existsSync(join("messages", locale, `${namespace}.json`)), false, `${locale}/${namespace}`);
    }
  }
});

test("setiap berkas katalog id terdaftar tepat di satu barrel", () => {
  const files = readdirSync("messages/id").filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
  const registered = [...MERCHANT_NAMESPACES, ...VISITOR_NAMESPACES].sort();
  assert.deepEqual(registered, files);
});

test("pemeriksa argumen menangkap nama argumen yang berbeda atau hilang", () => {
  const id = {
    greeting: "Halo {name}",
    count: { services: "{count, plural, other {# layanan untuk {staff}}}" },
    plain: "Simpan",
  };
  const en = {
    greeting: "Hello {nama}",
    count: { services: "{count, plural, one {# service} other {# services}}" },
    plain: "Save",
  };
  assert.deepEqual(argumentMismatches(id, en), [
    "greeting: {name} vs {nama}",
    "count.services: {count, staff} vs {count}",
  ]);
  assert.deepEqual(argumentMismatches(id, id), []);
});

test("loadMessages mengelompokkan per namespace", async () => {
  const messages = await loadMessages("en", ["common"]);
  assert.deepEqual(Object.keys(messages), ["common"]);
});
