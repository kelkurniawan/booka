// react-dom/server tidak bisa dimuat di bawah --conditions=react-server (script
// test:unit), jadi yang diuji di sini aturan murni komponen. Tampilan
// diperiksa lewat Storybook (marky-mark.stories.tsx) dan browser.
import assert from "node:assert/strict";
import { test } from "node:test";

import { loaderLabel } from "./loader-label";

test("loaderLabel: tanpa label, Memuat hanya untuk pembaca layar", () => {
  assert.deepEqual(loaderLabel(undefined), { text: "Memuat", visible: false });
});

test("loaderLabel: label kustom terlihat", () => {
  assert.deepEqual(loaderLabel("Menyiapkan halaman"), { text: "Menyiapkan halaman", visible: true });
});
