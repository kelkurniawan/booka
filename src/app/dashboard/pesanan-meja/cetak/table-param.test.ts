import assert from "node:assert/strict";
import test from "node:test";

import { parsePrintTableParam } from "./table-param";

test("meja kosong: semua meja; uuid: satu meja", () => {
  assert.equal(parsePrintTableParam(undefined), undefined);
  assert.equal(parsePrintTableParam(""), undefined);
  const id = "87878787-1000-0000-0000-000000000001";
  assert.equal(parsePrintTableParam(id), id);
});

test("bukan uuid atau dikirim ganda: null (halaman 404), tidak sampai ke query", () => {
  for (const bad of ["1", "x' or 1=1", "87878787-1000-0000-0000-00000000000z", ["a", "b"]]) {
    assert.equal(parsePrintTableParam(bad), null, JSON.stringify(bad));
  }
});
