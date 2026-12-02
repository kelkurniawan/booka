import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "use-intl/core";

import { idMessages } from "../../../messages/id";
import { LOCALES, type Locale } from "@/i18n/locales";
import { loadMessages } from "@/i18n/messages";
import { CHECKLIST_LINKS, GUIDE_STRUCTURE, checklistCopy, guideFor, guideKeyName } from "./content";
import { CHECKLIST_ORDER, GUIDE_PAGE_KEYS } from "./guide";

/** SHA-256 dari keluaran guideFor/checklistCopy (katalog id) untuk semua halaman dan langkah checklist. */
const GUIDE_ID_HASH = "f93ec6d3fbfd2d26fc07327a8b026061c6746117209396f37e07b51e35610fb2";

type Tree ={ [key: string]: Tree | string };

/** Kunci bertitik setiap daun katalog. */
const leafKeys = (v: Tree | string, prefix = ""): string[] =>
  typeof v === "string" ? [prefix.slice(0, -1)] : Object.entries(v).flatMap(([k, c]) => leafKeys(c, `${prefix}${k}.`));

/** Penerjemah namespace `guide` yang melempar bila kunci tidak ada (bawaannya diam-diam mengembalikan kunci). */
async function translator(locale: Locale) {
  const messages = (await loadMessages(locale, ["guide"])) as unknown as typeof idMessages;
  return createTranslator({
    locale,
    messages,
    namespace: "guide",
    onError: (error) => {
      throw error;
    },
  });
}

const strings = (v: unknown): string[] =>
  typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];

describe("isi panduan", () => {
  it("setiap halaman dan langkah punya struktur", () => {
    assert.deepEqual(Object.keys(GUIDE_STRUCTURE).sort(), [...GUIDE_PAGE_KEYS].sort());
    assert.deepEqual(Object.keys(CHECKLIST_LINKS).sort(), [...CHECKLIST_ORDER].sort());
    for (const [key, page] of Object.entries(GUIDE_STRUCTURE)) {
      assert.ok(page.points >= 3 && page.points <= 7, key);
      assert.ok(page.tour.length > 0, key);
      if (key !== "today") assert.equal(page.tour[0].target, null, `${key}: langkah pertama ringkasan`);
    }
  });

  for (const locale of LOCALES) {
    it(`teks ${locale} lengkap: tak ada kunci hilang atau teks kosong, tanpa video karangan`, async () => {
      const t = await translator(locale);
      for (const key of GUIDE_PAGE_KEYS) {
        const page = guideFor(key, t);
        assert.equal(page.video, null, key);
        assert.equal(page.points.length, GUIDE_STRUCTURE[key].points, key);
        assert.equal(page.tour.length, GUIDE_STRUCTURE[key].tour.length, key);
        assert.equal(page.note === null, !GUIDE_STRUCTURE[key].note, key);
        for (const s of strings(page)) assert.ok(s.trim() !== "", `${locale}/${key}`);
        for (const [i, step] of page.tour.entries()) {
          assert.ok(step.title.trim() !== "" && step.body.trim() !== "", `${locale}/${key}: langkah ${i + 1}`);
          assert.equal(step.target, GUIDE_STRUCTURE[key].tour[i].target, `${locale}/${key}: sorotan langkah ${i + 1}`);
        }
      }
      for (const key of CHECKLIST_ORDER) {
        const copy = checklistCopy(key, t);
        for (const s of [copy.title, copy.body, copy.ctaLabel]) assert.ok(s.trim() !== "", `${locale}/${key}`);
        assert.equal(copy.ctaHref, CHECKLIST_LINKS[key]);
      }
    });

    it(`teks ${locale} tanpa karakter terlarang DESIGN.md dan tanpa URL`, async () => {
      const t = await translator(locale);
      const all = [
        ...GUIDE_PAGE_KEYS.map((key) => guideFor(key, t)),
        ...CHECKLIST_ORDER.map((key) => checklistCopy(key, t)),
      ];
      // "menit" hanya diperiksa di teks Indonesia; kata itu tidak ada di bahasa lain.
      const forbidden = locale === "id" ? /[—–·→✓✕]|https?:\/\/|\bmenit\b/ : /[—–·→✓✕]|https?:\/\//;
      for (const s of strings(all)) assert.doesNotMatch(s, forbidden, s);
    });
  }

  it("teks Indonesia tidak berubah diam-diam", async () => {
    const t = await translator("id");
    const output = {
      pages: Object.fromEntries(GUIDE_PAGE_KEYS.map((key) => [key, guideFor(key, t)])),
      checklist: Object.fromEntries(CHECKLIST_ORDER.map((key) => [key, checklistCopy(key, t)])),
    };
    const hash = createHash("sha256").update(JSON.stringify(output)).digest("hex");
    // Teks id adalah sumber kebenaran dan harus sama persis dengan teks panduan sebelum diterjemahkan.
    // Bila Anda sengaja mengubah teks Indonesia (halaman berubah), perbarui hash ini bersama en, zh, ja.
    assert.equal(hash, GUIDE_ID_HASH);
  });

  it("setiap kunci katalog id dipakai, dan setiap kunci yang dipakai ada", async () => {
    const used = new Set<string>();
    for (const key of GUIDE_PAGE_KEYS) {
      const s = GUIDE_STRUCTURE[key];
      const base = `pages.${guideKeyName(key)}`;
      used.add(`${base}.title`).add(`${base}.summary`);
      if (s.note) used.add(`${base}.note`);
      for (let i = 1; i <= s.points; i++) used.add(`${base}.points.${i}.term`).add(`${base}.points.${i}.text`);
      for (let i = 1; i <= s.tour.length; i++) used.add(`${base}.tour.${i}.title`).add(`${base}.tour.${i}.body`);
    }
    for (const key of CHECKLIST_ORDER) {
      for (const f of ["title", "body", "cta"]) used.add(`checklist.${key.toLowerCase()}.${f}`);
    }
    // Teks komponen: t("kunci") di berkas yang memuat useTranslations("guide") atau "guide.<bagian>".
    for (const file of readdirSync("src/components/guide").filter((f) => /\.tsx$/.test(f) && !/\.stories\./.test(f))) {
      const source = readFileSync(join("src/components/guide", file), "utf8");
      const scope = source.match(/const t = useTranslations\("guide(?:\.(\w+))?"\)/);
      if (!scope) continue;
      for (const m of source.matchAll(/\bt\("([\w.]+)"/g)) used.add(scope[1] ? `${scope[1]}.${m[1]}` : m[1]);
    }
    const catalog = (await loadMessages("id", ["guide"])) as { guide: Tree };
    const defined = new Set(leafKeys(catalog.guide));
    assert.deepEqual([...defined].filter((k) => !used.has(k)).sort(), [], "kunci katalog yatim");
    assert.deepEqual([...used].filter((k) => !defined.has(k)).sort(), [], "kunci dipakai tapi tidak ada");
  });

  it("kunci halaman sama dengan constraint migration", () => {
    const sql = readFileSync("supabase/migrations/20261205000200_guide_demo_page.sql", "utf8");
    const list = sql.match(/tours_seen <@ array\[([^\]]+)\]/)?.[1] ?? "";
    assert.deepEqual([...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort(), [...GUIDE_PAGE_KEYS].sort());
  });

  it("setiap target tur terpasang di kode aplikasi", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(p) && !/\.stories\.tsx$/.test(p) ? [p] : [];
      });
    const source = walk("src").map((p) => readFileSync(p, "utf8")).join("\n");
    const targets = new Set(
      Object.values(GUIDE_STRUCTURE).flatMap((p) => p.tour.flatMap((s) => (s.target ? [s.target] : []))),
    );
    // Menerima data-tour="x", data-tour={"x"}, dan properti tour: "x" / tour="x" (item nav yang dirender dari larik).
    for (const t of targets) {
      assert.match(source, new RegExp(`tour\\s*[=:]\\s*\\{?["']${t}["']`), `target "${t}" tidak ditemukan`);
    }
  });
});
