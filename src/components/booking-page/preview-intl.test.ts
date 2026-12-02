import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

/** Merender lewat proses terpisah (lihat preview-intl.render.ts); `mode` "wrapped" memakai VisitorPreviewIntl. */
function render(mode: "wrapped" | "bare"): { html: string; errors: string[] } {
  const out = spawnSync(process.execPath, ["--import", "tsx", "src/components/booking-page/preview-intl.render.ts", mode], {
    encoding: "utf8",
  });
  assert.equal(out.status, 0, out.stderr);
  return JSON.parse(out.stdout) as { html: string; errors: string[] };
}

test("pratinjau dashboard berbahasa zh: komponen pengunjung dalam VisitorPreviewIntl tampil id tanpa galat", () => {
  const { html, errors } = render("wrapped");
  assert.deepEqual(errors, []);
  // Satu pita saja: DemoRibbon isDemo=false tidak merender apa pun. Warna hanya dari token tema.
  assert.equal(html.match(/role="note"/g)?.length, 1);
  assert.match(
    html,
    /<p role="note"[^>]*style="background-color:var\(--primary\);color:var\(--primary-foreground\)">Akun demo Marky\. Pesanan di sini tidak diproses sungguhan\.<\/p>/,
  );
  assert.match(html, /Pertanyaan umum/);
  assert.match(html, /Dengan siapa\?/);
  assert.match(html, /Langkah 1/);
  assert.doesNotMatch(html, /booking\./);
});

test("tanpa VisitorPreviewIntl, dashboard zh tidak punya katalog pengunjung (alasan pembungkus ada)", () => {
  const { html, errors } = render("bare");
  assert.ok(errors.length > 0);
  assert.match(html, /booking\.demoRibbon/);
});
