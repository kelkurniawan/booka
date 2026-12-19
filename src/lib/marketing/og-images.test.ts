import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import test from "node:test";

// Semua halaman landing mengisi `openGraph`, yang membuang gambar dari segmen induk.
test("setiap halaman landing punya opengraph-image di segmennya sendiri", () => {
  const root = "src/app/(marketing)";
  const pages = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => basename(path) === "page.tsx")
    .map((path) => join(root, path));
  assert.ok(pages.length >= 4, `hanya ${pages.length} halaman ditemukan`);
  const missing = pages.filter((page) => !existsSync(join(dirname(page), "opengraph-image.tsx")));
  assert.deepEqual(missing, []);
});
