import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ts from "typescript";

import { idMessages } from "../../messages/id";

/**
 * Teks yang dikembalikan aksi server atau ditampilkan toast di wilayah merchant harus Indonesia
 * yang ada di katalog `id` (lalu diterjemahkan saat tampil lewat i18n-errors.ts atau t()), bukan
 * kalimat Indonesia tanpa kunci. no-hardcoded-text.test.ts menjaga JSX; ini menjaga yang lain.
 */
const ROOTS = ["src/app/dashboard", "src/app/onboarding"];
/** Properti objek yang nilainya sampai ke merchant sebagai teks. */
const TEXT_PROPS = new Set(["message", "error", "warning", "description", "title", "reason", "hint", "label", "text", "detail"]);

/**
 * Tidak dipindai dengan alasan: `console.*` dan `throw new Error(...)` (log dan galat yang ditangkap
 * error boundary, tidak pernah teks UI), judul bagian CSV analitik (isi berkas unduhan, bukan UI),
 * dan nilai `cancel_reason` yang ditulis ke database (booking-state.ts, dibaca cron sebagai kunci).
 * Pemindai hanya melihat literal di properti bernama teks, argumen toast.*, dan konstanta bernama
 * pesan; teks yang lewat fungsi lain dijaga tes tiap fiturnya.
 */
const EXCLUDED_FILES = ["src/app/dashboard/analitik/csv/route.ts"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name) ? [full] : [];
  });
}

function leaves(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap(leaves);
}

const ARGUMENT = /\{\s*(\w+)\s*(?:,(?:[^{}]|\{[^{}]*\})*)?\}/g;
const PLACEHOLDER = "§";
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Setiap teks katalog id sebagai regex: argumen ICU cocok dengan apa saja, termasuk sisipan template. */
const CATALOG = leaves(idMessages).flatMap((text) => {
  const parts = text.split(ARGUMENT).filter((_, i) => i % 2 === 0);
  // Teks yang hampir seluruhnya argumen ("{detail}") akan cocok dengan kalimat apa pun.
  if (parts.length > 1 && parts.join("").replace(/[\s.,:;()/-]/g, "").length < 6) return [];
  return [new RegExp(`^${parts.map(escape).join(".+?")}$`, "s")];
});

/** Kalimat manusia: ada spasi dan huruf; kode seperti "BK115" atau "invalid_sector" bukan teks. */
const isSentence = (text: string) => /\s/.test(text.trim()) && /\p{L}{3}/u.test(text);

export function findUntranslated(fileName: string, source: string): string[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = source.split("\n");
  const out: string[] = [];
  const check = (node: ts.Expression) => {
    let text: string | null = null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
    else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((s) => PLACEHOLDER + s.literal.text).join("");
    if (text === null || !isSentence(text.replaceAll(PLACEHOLDER, ""))) return;
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    if (lines[line].includes("i18n-ignore")) return;
    if (!CATALOG.some((re) => re.test(text))) out.push(`${fileName}:${line + 1}: ${text.replaceAll(PLACEHOLDER, "${}")}`);
  };
  const branches = (node: ts.Expression): void => {
    if (ts.isParenthesizedExpression(node)) branches(node.expression);
    else if (ts.isConditionalExpression(node)) {
      branches(node.whenTrue);
      branches(node.whenFalse);
    }
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
      branches(node.left);
      branches(node.right);
    }
    else check(node);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && TEXT_PROPS.has(node.name.getText(sf))) branches(node.initializer);
    else if (ts.isVariableDeclaration(node) && node.initializer && /(MESSAGE|ERROR|TEXT|NOTE|HINT|TITLE|LABEL)/i.test(node.name.getText(sf))) branches(node.initializer);
    else if (ts.isCallExpression(node) && /^toast\.\w+$/.test(node.expression.getText(sf))) node.arguments.forEach((a) => branches(a));
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

test("pemindai menandai kalimat Indonesia tanpa kunci katalog", () => {
  const source = [
    'toast.error("Kalimat ini tidak ada di katalog");',
    'toast.success("Akun demo dibuat.");',
    "const a = { ok: false, message: `Gagal pada ${x} sekarang juga` };",
    'const b = { error: "BK115", message: "Fitur ini hanya untuk akun pemilik demo." };',
  ].join("\n");
  assert.deepEqual(findUntranslated("a.ts", source), [
    "a.ts:1: Kalimat ini tidak ada di katalog",
    "a.ts:3: Gagal pada ${} sekarang juga",
  ]);
});

test("aksi server dan toast di wilayah merchant tidak mengembalikan teks Indonesia tanpa kunci", () => {
  const findings = ROOTS.flatMap(files)
    .filter((f) => !EXCLUDED_FILES.includes(f))
    .flatMap((f) => findUntranslated(f, readFileSync(f, "utf8")));
  assert.deepEqual(findings, [], `Teks belum ada di katalog:\n${findings.join("\n")}`);
});
