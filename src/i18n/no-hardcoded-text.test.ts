import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ts from "typescript";

import { EXTRACTED_DIRS } from "./extracted-dirs";

/** Atribut JSX yang isinya tampil sebagai teks atau dibacakan pembaca layar. */
const TEXT_ATTRIBUTES = new Set(["placeholder", "aria-label", "title", "alt", "label", "description"]);
const LOGICAL = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);

/**
 * Teks UI yang ditulis langsung di JSX: teks JSX, literal yang tampil di `{...}`, dan nilai atribut
 * berteks. Baris yang memuat `i18n-ignore` dilewati (nama merek, kode).
 * shortcut: literal di dalam panggilan fungsi, toast, dan konstanta tidak terdeteksi; perluas bila
 * pemeriksaan Task 13 menemukan teks yang lolos.
 */
function findHardcodedText(fileName: string, source: string): string[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = source.split("\n");
  const findings: string[] = [];
  const report = (node: ts.Node, text: string) => {
    if (!/\p{L}/u.test(text)) return;
    // getStart melewati spasi di awal teks JSX, jadi barisnya baris huruf pertama.
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    if (!lines[line].includes("i18n-ignore")) {
      findings.push(`${fileName}:${line + 1}: ${text.trim().replace(/\s+/g, " ")}`);
    }
  };
  // Hanya literal yang memang tampil: langsung, cabang ternary, atau sisi kanan &&, ||, ??.
  const literals = (node: ts.Expression | undefined): void => {
    if (!node) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) report(node, node.text);
    else if (ts.isTemplateExpression(node)) {
      report(node.head, node.head.text);
      for (const span of node.templateSpans) report(span.literal, span.literal.text);
    } else if (ts.isParenthesizedExpression(node)) literals(node.expression);
    else if (ts.isConditionalExpression(node)) {
      literals(node.whenTrue);
      literals(node.whenFalse);
    } else if (ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind)) literals(node.right);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) report(node, node.text);
    else if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      literals(node.expression);
    } else if (ts.isJsxAttribute(node) && TEXT_ATTRIBUTES.has(node.name.getText(sf))) {
      const value = node.initializer;
      if (value && ts.isStringLiteral(value)) report(value, value.text);
      else if (value && ts.isJsxExpression(value)) literals(value.expression);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return findings;
}

/** Berkas .tsx langsung di direktori itu; subdirektori didaftarkan sendiri. Storybook dan tes tidak tampil ke merchant. */
const tsxFiles = (dir: string) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".tsx") && !/\.(stories|test)\.tsx$/.test(f))
    .map((f) => join(dir, f));

test("pemindai menemukan teks JSX, literal yang tampil, dan atribut berteks", () => {
  const source = [
    "export const A = ({ on, n }: { on: boolean; n: number }) => (",
    '  <div title="Judul" className="text-sm">',
    "    Halo dunia",
    '    {on ? "Aktif" : "Nonaktif"}',
    "    {`${n} layanan`}",
    '    <input placeholder={"Cari"} aria-label="Cari booking" type="search" />',
    "    <span>Marky</span> {/* i18n-ignore */}",
    '    <img alt="" src="/x.png" />',
    '    {n > 0 && "Ada"}',
    '    {on === "x" ? null : " · "}',
    "  </div>",
    ");",
  ].join("\n");
  assert.deepEqual(findHardcodedText("a.tsx", source), [
    "a.tsx:2: Judul",
    "a.tsx:3: Halo dunia",
    "a.tsx:4: Aktif",
    "a.tsx:4: Nonaktif",
    "a.tsx:5: layanan",
    "a.tsx:6: Cari",
    "a.tsx:6: Cari booking",
    "a.tsx:9: Ada",
  ]);
});

test("direktori yang sudah diekstrak tidak punya teks UI tertulis langsung", () => {
  const findings = EXTRACTED_DIRS.flatMap(tsxFiles).flatMap((file) =>
    findHardcodedText(file, readFileSync(file, "utf8")),
  );
  assert.deepEqual(findings, [], `Teks belum dipindah ke katalog:\n${findings.join("\n")}`);
});

/** Setiap direktori merchant yang punya .tsx (non-recursive) wajib terdaftar, supaya fitur baru tidak lolos pemindaian. */
const dirsUnder = (root: string): string[] => [
  root,
  ...readdirSync(root, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? dirsUnder(join(root, e.name)) : [])),
];

test("setiap direktori wilayah merchant yang berisi .tsx terdaftar di EXTRACTED_DIRS", () => {
  const roots = [
    "src/app/dashboard",
    "src/app/onboarding",
    ...["layout", "schedule", "booking", "invoice", "analytics", "guide", "onboarding"].map((d) => `src/components/${d}`),
  ];
  const missing = roots
    .flatMap(dirsUnder)
    .filter((d) => tsxFiles(d).length > 0 && !EXTRACTED_DIRS.includes(d));
  assert.deepEqual(missing, [], `Direktori belum didaftarkan di extracted-dirs.ts:\n${missing.join("\n")}`);
});
