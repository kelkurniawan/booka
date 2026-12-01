import assert from "node:assert/strict";
import { test } from "node:test";

import { csvCell, toCsv } from "./csv";

test("koma dan kutip di-escape", () => {
  assert.equal(csvCell('Potong, "Premium"'), '"Potong, ""Premium"""');
  assert.equal(csvCell("biasa"), "biasa");
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(1500000), "1500000");
});

test("awalan rumus diberi kutip tunggal", () => {
  for (const s of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"]) assert.ok(csvCell(s).startsWith("'") || csvCell(s).startsWith("\"'"), s);
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell(-5), "-5"); // angka asli tidak diubah
});

test("BOM di awal, blok dipisah baris kosong", () => {
  const out = toCsv([
    { title: "A", rows: [["x", 1]] },
    { title: "B", rows: [] },
  ]);
  assert.equal(out, "﻿A\r\nx,1\r\n\r\nB\r\n");
});
