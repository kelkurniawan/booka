import assert from "node:assert/strict";
import { test } from "node:test";

import { INK_HEX, MARK_PATH, MARK_TRANSFORM, PAPER_HEX, markDataUri, markSvg } from "./mark";

test("markSvg: satu goresan m berlingkar dengan ujung spidol miring", () => {
  const svg = markSvg({});
  assert.match(svg, /viewBox="0 0 100 100"/);
  assert.equal(svg.match(/<path/g)?.length, 1);
  assert.ok(svg.includes(MARK_PATH));
  assert.ok(svg.includes(`transform="${MARK_TRANSFORM}"`));
  assert.match(svg, new RegExp(`stroke="${INK_HEX}"`));
});

test("markSvg adaptive: warna kertas saat prefers-color-scheme dark", () => {
  const svg = markSvg({ adaptive: true });
  assert.match(svg, /@media \(prefers-color-scheme: dark\)/);
  assert.ok(svg.includes(PAPER_HEX));
});

test("markSvg tile: kotak latar lalu simbol diperkecil", () => {
  const svg = markSvg({ color: PAPER_HEX, tile: { background: INK_HEX, radius: 22, scale: 0.62 } });
  assert.match(svg, new RegExp(`<rect[^>]*rx="22"[^>]*fill="${INK_HEX}"`));
  assert.match(svg, /scale\(0\.62\)/);
});

test("markSvg size: atribut width dan height", () => {
  assert.match(markSvg({ size: 32 }), /width="32" height="32"/);
});

test("markDataUri: base64 svg", () => {
  assert.match(markDataUri({}), /^data:image\/svg\+xml;base64,/);
});
