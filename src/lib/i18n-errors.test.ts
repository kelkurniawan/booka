import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { createTranslator } from "use-intl/core";

import { idMessages } from "../../messages/id";
import { LOCALES, type Locale } from "../i18n/locales";
import errorsEn from "../../messages/en/errors.json";
import errorsJa from "../../messages/ja/errors.json";
import errorsZh from "../../messages/zh/errors.json";
import validationEn from "../../messages/en/validation.json";
import validationJa from "../../messages/ja/validation.json";
import validationZh from "../../messages/zh/validation.json";
import { isKnownBookingError, mapBookingError } from "./booking/errors";
import { GENERIC_ORDER_ERROR, mapOrderError } from "./orders/errors";
import { linksErrorMessage } from "./funnel/links-errors";
import { dbMessageText, errorText, validationText, type Translator } from "./i18n-errors";
import { buttonContrastMessage } from "./theme/contrast";
import { formatRuleOverlap } from "./booking/court";
import { usernameSchema } from "./validations/merchant";
import { serviceSchema } from "./validations/service";
import { voucherFormSchema } from "./validations/voucher";
import { diningLayoutSchema } from "./validations/dining";
import { staffProfileSchema } from "./validations/staff";
import { availabilitySchema } from "./validations/availability";
import { validateClipFile, validateImageFile, validateVideoFile } from "./media/limits";
import { PESAN_PATH_TIDAK_VALID } from "./media/path";
import { bannerFormSchema } from "./validations/banner";

type Namespace = "validation" | "errors";

const CATALOGS: Record<Locale, Record<Namespace, unknown>> = {
  id: { validation: idMessages.validation, errors: idMessages.errors },
  en: { validation: validationEn, errors: errorsEn },
  zh: { validation: validationZh, errors: errorsZh },
  ja: { validation: validationJa, errors: errorsJa },
};

const translator = (locale: Locale, namespace: Namespace) =>
  createTranslator({ locale, messages: { [namespace]: CATALOGS[locale][namespace] }, namespace } as never) as unknown as Translator;

const T = Object.fromEntries(
  LOCALES.map((locale) => [locale, { validation: translator(locale, "validation"), errors: translator(locale, "errors") }]),
) as Record<Locale, Record<Namespace, Translator>>;

const leaves = (v: unknown, prefix = ""): [string, string][] =>
  typeof v === "string"
    ? [[prefix.slice(0, -1), v]]
    : v && typeof v === "object"
      ? Object.entries(v).flatMap(([k, child]) => leaves(child, `${prefix}${k}.`))
      : [];

const message = (result: { success: boolean; error?: { issues: { message: string }[] } }, index = 0) =>
  result.error?.issues[index]?.message ?? "";

// ---------- errorText ----------

test("errorText: kode dikenal, alias SQLSTATE, dan kunci cadangan", () => {
  const t = T.en.errors;
  assert.equal(errorText(t, "BK060", "bookingFailed"), "There is no room for this number of guests at that time. Please choose another time.");
  assert.equal(errorText(t, "55P03", "bookingFailed"), errorText(t, "BUSY", "bookingFailed"));
  assert.equal(errorText(t, "23514", "bookingFailed"), errorText(t, "22023", "bookingFailed"));
  assert.equal(errorText(t, "PGRST301", "bookingFailed"), "The booking could not be created. Please try again.");
  assert.equal(errorText(t, undefined, "ORDER_FAILED"), "Something went wrong. Try again in a moment.");
  // Subpohon `db` bukan kode.
  assert.equal(errorText(t, "db", "bookingFailed"), "The booking could not be created. Please try again.");
});

// ---------- teks id katalog = teks id peta kode ----------

/** Kode di docs/ERROR-CODES.md (kolom pertama): BK###, rentang "BK040 sampai BK046", dan SQLSTATE. */
function docCodes(): string[] {
  const codes = new Set<string>();
  for (const line of readFileSync("docs/ERROR-CODES.md", "utf8").split("\n")) {
    const cell = /^\| ([^|]+) \|/.exec(line)?.[1];
    if (!cell || cell === "Kode" || cell.startsWith("---")) continue;
    const range = /(BK\d{3}) sampai (BK\d{3})/.exec(cell);
    if (range) {
      for (let n = Number(range[1].slice(2)); n <= Number(range[2].slice(2)); n++) codes.add(`BK${String(n).padStart(3, "0")}`);
      continue;
    }
    for (const token of cell.split(/[,\s]+/)) if (/^(BK\d{3}|P\d{4}|\d{2}[0-9A-Z]{3}|[A-Za-z_]{4,})$/.test(token)) codes.add(token);
  }
  return [...codes];
}

/**
 * Kode di docs yang tidak pernah sampai ke merchant (pelanggan, pengunjung, webhook, atau API
 * publik) atau yang dipetakan lokal per fitur di katalog area. Alasannya tercatat di sini.
 */
const NOT_FOR_MERCHANTS = new Set([
  // Pelanggan: ubah jadwal dan batal lewat /pesanan/[token] (customer-manage.ts), tetap Indonesia di rilis 1.
  "BK040", "BK041", "BK042", "BK043", "BK044", "BK045", "BK046",
  // Webhook dan gateway: tidak sampai ke pengguna.
  "BK102x", "BK106", "BK107",
  // Halaman 404 umum.
  "BK103", "BK104",
  // BK105 dipetakan loader ke ANALYTICS_RANGE_INVALID.
  "BK105",
  // Dipetakan lokal di katalog fitur (nama lapangan ganda, username onboarding, dan seterusnya).
  "23505", "P0001x",
  // API publik pesanan, pembayaran, dan voucher (kode mesin atau pesan publik).
  "RATE_LIMITED", "rate_limited", "error", "GATEWAY", "PAYMENT_FAILED", "not_found", "invalid_body",
  "save_failed", "price_higher", "no_court_free", "outside_hours", "slot_taken", "slot_in_past", "new_slot_too_soon",
  "reschedule_limit_reached", "reschedule_deadline_passed", "reschedule_not_allowed", "booking_not_changeable",
  "staff_unavailable", "table_full", "table_occupied", "duration_required", "duration_invalid",
  "court_service_not_supported", "court_load_failed", "validation", "invalid_path", "court_not_found", "photo_not_found",
  "Zod", "lainnya", "kode", "tanpa", "PGRST", "karakter", "lain",
]);

test("setiap kode di docs yang bisa sampai ke merchant punya errors.<KODE> di keempat bahasa", () => {
  const aliased = (code: string) => (code === "55P03" ? "BUSY" : code === "23514" ? "22023" : code);
  const missing: string[] = [];
  for (const code of docCodes()) {
    if (NOT_FOR_MERCHANTS.has(code)) continue;
    for (const locale of LOCALES) {
      const t = T[locale].errors as unknown as { has(key: string): boolean };
      if (!t.has(aliased(code))) missing.push(`${locale}:${code}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("kode di katalog errors tercatat di docs/ERROR-CODES.md atau pemetaan kodenya", () => {
  const docs = readFileSync("docs/ERROR-CODES.md", "utf8");
  const internal = new Set(["bookingFailed", "sandboxKeyMismatch", "LINKS_SESSION", "LINKS_GENERIC", "BK010_DOMAIN", "db"]);
  const unlisted = Object.keys(idMessages.errors).filter((key) => !internal.has(key) && !docs.includes(key));
  assert.deepEqual(unlisted, []);
});

test("teks id errors identik dengan peta booking, pesanan meja, dan tautan", () => {
  const catalog = idMessages.errors as unknown as Record<string, string>;
  for (const code of docCodes().concat(["55P03", "23514"])) {
    if (!isKnownBookingError(code)) continue;
    const key = code === "55P03" ? "BUSY" : code === "23514" ? "22023" : code;
    assert.equal(catalog[key], mapBookingError(code).message, `booking ${code}`);
  }
  assert.equal(catalog.bookingFailed, mapBookingError("tidak-dikenal").message);
  for (const code of docCodes().concat(["55P03"])) {
    const mapped = mapOrderError(code);
    if (mapped === GENERIC_ORDER_ERROR) continue;
    assert.equal(catalog[mapped.code], mapped.message, `pesanan ${code}`);
  }
  assert.equal(catalog.ORDER_FAILED, GENERIC_ORDER_ERROR.message);
  assert.equal(catalog.BK080, linksErrorMessage("BK080"));
  assert.equal(catalog.BK081, linksErrorMessage("BK081"));
  assert.equal(catalog.LINKS_SESSION, linksErrorMessage("42501"));
  assert.equal(catalog.LINKS_GENERIC, linksErrorMessage(undefined));
});

test("setiap kode errors punya terjemahan berbeda dari teks Indonesia di en, zh, dan ja", () => {
  for (const [key, id] of leaves(idMessages.errors)) {
    if (key.includes(".")) continue; // subpohon db: dicek di tes pesan trigger
    for (const locale of ["en", "zh", "ja"] as const) {
      assert.notEqual(errorText(T[locale].errors, key, "bookingFailed"), id, `${locale}:${key}`);
    }
  }
});

// ---------- pesan trigger database ----------

test("pesan trigger P0001 yang dikenal diterjemahkan, sisanya jadi pesan umum tanpa teks mentah", () => {
  for (const locale of LOCALES) {
    const t = T[locale].errors;
    const generic = errorText(t, "P0001", "bookingFailed");
    assert.equal(dbMessageText(t, "relation \"x\" does not exist"), generic);
    assert.equal(dbMessageText(t, undefined), generic);
  }
  assert.equal(dbMessageText(T.id.errors, "Tema BERANI hanya tersedia untuk paket Pro."), "Tema BERANI hanya tersedia untuk paket Pro.");
  assert.equal(dbMessageText(T.en.errors, "Tema BERANI hanya tersedia untuk paket Pro."), "The BERANI theme is only available on the Pro plan.");
  assert.equal(dbMessageText(T.ja.errors, "Satu layanan maksimal 5 gambar."), "1つのサービスに登録できる画像は最大5枚です。");
  assert.equal(dbMessageText(T.id.errors, "Satu lapangan maksimal 5 foto."), "Satu lapangan maksimal 5 foto.");
});

// ---------- validasi ----------

/** Teks contoh untuk argumen ICU supaya teks `id` bisa dibentuk ulang dari templatnya. */
const SAMPLE: Record<string, string> = { min: "3", max: "40", start: "17.00", end: "19.00", rule: "2", days: "Senin", name: "Meja 1", a: "A1", b: "A2", preset: "BERANI" };

test("setiap teks id validation dikenali kembali ke kuncinya sendiri dan tampil identik", () => {
  const t = T.id.validation;
  for (const [key, text] of leaves(idMessages.validation)) {
    if (key.startsWith("contrast.")) continue; // rasio berformat angka; dicek di tes kontras
    const sample = text.replace(/\{\s*(\w+)\s*(?:,[^{}]*)?\}/g, (_, name: string) => SAMPLE[name] ?? "x");
    assert.equal(validationText(t, sample), sample, key);
  }
});

test("setiap teks validation punya terjemahan berbeda di en, zh, dan ja", () => {
  for (const [key, text] of leaves(idMessages.validation)) {
    if (key.startsWith("days") || key.startsWith("contrast.")) continue;
    const sample = text.replace(/\{\s*(\w+)\s*(?:,[^{}]*)?\}/g, (_, name: string) => SAMPLE[name] ?? "x");
    for (const locale of ["en", "zh", "ja"] as const) {
      assert.notEqual(validationText(T[locale].validation, sample), sample, `${locale}:${key}`);
    }
  }
});

test("pesan skema Zod tetap Indonesia dan diterjemahkan saat ditampilkan", () => {
  const cases: { id: string; en: string; zh: string; ja: string; id2?: string }[] = [];
  const check = (idText: string, en: string, zh: string, ja: string) => cases.push({ id: idText, en, zh, ja });

  const username = message(usernameSchema.safeParse("ab"));
  check(username, "At least 3 characters", "至少3个字符", "3文字以上で入力してください");

  const service = serviceSchema.safeParse({
    name: "A", description: "", price: 0, duration_minutes: 3, payment_mode: "FULL",
    partyMin: 0, partyMax: 1, seatDurationMinutes: 1000,
  });
  const serviceMessages = service.error?.issues.map((i) => i.message) ?? [];
  assert.ok(serviceMessages.includes("Nama layanan minimal 2 karakter"));
  assert.ok(serviceMessages.includes("Durasi minimal 5 menit"));
  assert.ok(serviceMessages.includes("Jumlah tamu minimal minimal 1"));
  assert.ok(serviceMessages.includes("Lama duduk maksimal 480"));
  check("Jumlah tamu minimal minimal 1", "The minimum number of guests must be at least 1", "最少人数至少为1", "最少人数は1以上にしてください");
  check("Lama duduk maksimal 480", "The seating time can be at most 480", "用餐时长最多为480", "滞在時間は480以下にしてください");

  const voucher = voucherFormSchema.safeParse({
    code: "ABCDE", kind: "FIXED", value: 1000, quota: 100001, is_public: "on", scope: "all",
  });
  assert.equal(message(voucher), "Total kuota maksimal 100.000");
  check("Total kuota maksimal 100.000", "The total quota can be at most 100,000", "总名额最多为100,000", "利用枠の合計は100,000以下にしてください");

  const dining = diningLayoutSchema.safeParse({
    areas: [{ id: crypto.randomUUID(), name: "A", sort_order: 0 }],
    tables: [{
      id: crypto.randomUUID(), area_id: crypto.randomUUID(), name: "Meja 1", min_seats: 4, max_seats: 2,
      shape: "RECT", grid_x: 0, grid_y: 0, grid_w: 2, grid_h: 2, note: null, bookable_online: true,
      joinable_with: [], sort_order: 0,
    }],
  });
  const diningMessages = dining.error?.issues.map((i) => i.message) ?? [];
  assert.ok(diningMessages.includes("Meja Meja 1 tidak punya area"));
  check("Kursi minimum meja Meja 1 melebihi maksimum", "The minimum seats of table Meja 1 exceed its maximum", "桌位 Meja 1 的最少座位数超过了最多座位数", "テーブル Meja 1 の最少席数が最大席数を超えています");

  const staff = staffProfileSchema.safeParse({
    role: "x".repeat(41), bio: "", tags: ["a", "A", "b", "c", "d", "e"], photo_path: null, show_motion: false,
  });
  assert.ok((staff.error?.issues ?? []).some((i) => i.message === "Peran maksimal 40 karakter"));
  check("Peran maksimal 40 karakter", "The role can be at most 40 characters", "职位最多40个字符", "役割は40文字以内で入力してください");
  check("Maksimal 5 keahlian", "At most 5 skills", "最多5项技能", "スキルは最大5つまでです");

  const hours = availabilitySchema.safeParse({ day_of_week: 3, start_time: "10:00", end_time: "09:00" });
  check(message(hours), "The end time must be after the start time", "结束时间必须晚于开始时间", "終了時刻は開始時刻より後にしてください");

  const banner = bannerFormSchema.safeParse({ source: "TEMPLATE", title: "" });
  assert.equal(message(banner), "Judul wajib diisi");
  check("Judul wajib diisi", "The title is required", "请填写标题", "タイトルを入力してください");
  check("Judul maksimal 60 karakter", "The title can be at most 60 characters", "标题最多60个字符", "タイトルは60文字以内で入力してください");

  for (const c of cases) {
    assert.equal(validationText(T.id.validation, c.id), c.id);
    assert.equal(validationText(T.en.validation, c.id), c.en);
    assert.equal(validationText(T.zh.validation, c.id), c.zh);
    assert.equal(validationText(T.ja.validation, c.id), c.ja);
  }
});

test("pesan tumpang tindih jam ramai menerjemahkan daftar hari dan jamnya", () => {
  const id = formatRuleOverlap({ days: [1, 2, 3], start: "17:00", end: "19:00", ruleIndex: 1, with: 0 } as never);
  assert.equal(id, "Senin, Selasa dan Rabu 17.00 sampai 19.00 sudah masuk aturan 1. Ubah jam selesainya atau lepas harinya.");
  assert.equal(validationText(T.id.validation, id), id);
  assert.equal(
    validationText(T.en.validation, id),
    "Monday, Tuesday and Wednesday 17.00 to 19.00 is already covered by rule 1. Change the end time or remove the days.",
  );
  assert.equal(
    validationText(T.ja.validation, id),
    "月曜日、火曜日、水曜日 17.00〜19.00 はすでにルール 1 に含まれています。終了時刻を変更するか、曜日を外してください。",
  );
});

test("validasi berkas dan klip menghasilkan teks Indonesia yang tetap, diterjemahkan saat ditampilkan", () => {
  const messages = [
    validateImageFile({ type: "image/gif", size: 1 }),
    validateImageFile({ type: "image/png", size: 13 * 1024 * 1024 }),
    validateVideoFile({ type: "video/avi", size: 1 }, 1),
    validateVideoFile({ type: "video/mp4", size: 21 * 1024 * 1024 }, 1),
    validateVideoFile({ type: "video/mp4", size: 1 }, 31),
    validateClipFile({ type: "image/bmp", size: 1 }, 1),
    validateClipFile({ type: "image/gif", size: 9 * 1024 * 1024 }, 1),
    validateClipFile({ type: "image/gif", size: 1 }, 6),
    PESAN_PATH_TIDAK_VALID,
  ] as string[];
  assert.equal(messages[0], "Format gambar harus JPG, PNG, atau WebP.");
  for (const text of messages) {
    for (const locale of ["en", "zh", "ja"] as const) {
      assert.notEqual(validationText(T[locale].validation, text), text, `${locale}: ${text}`);
    }
  }
  assert.equal(validationText(T.en.validation, "Gagal memproses klip. Coba lagi."), "The clip could not be processed. Try again.");
  assert.equal(validationText(T.en.validation, "teks tak dikenal"), "teks tak dikenal");
  assert.equal(validationText(T.en.validation, "teks tak dikenal", "cadangan"), "cadangan");
});

test("pesan kontras tombol: kunci katalog sama dengan teks Indonesia buttonContrastMessage", () => {
  const theme = (patch: object) => ({ buttonText: "#ffffff", buttonFill: "#000000", accentFill: "#000000", buttonStyle: "FILLED", ...patch }) as never;
  const ok = buttonContrastMessage(theme({})).message;
  assert.equal(
    T.id.validation("contrast.ok" as never, { ratio: 21 } as never),
    ok,
  );
  assert.equal(T.en.validation("contrast.ok" as never, { ratio: 4.5 } as never), "The button text is easy to read (contrast 4.5:1). It meets the WCAG AA standard.");
});

// ---------- sumber ----------

test("semua teks pesan di skema validasi merchant punya padanan di katalog validation", () => {
  // auth.ts: halaman masuk dan daftar adalah wilayah pengunjung. Pesan kontrak API internal tidak tampil.
  const IGNORE = new Set(["auth.ts"]);
  // Label argumen dan templat berlabel: tiap labelnya punya kunci sendiri (instagramHandle, partyMinNumber, ...).
  const INTERNAL = new Set(["startUtc dan durationMinutes harus dikirim bersama", "Nama pengguna 3 tidak valid", "Jumlah tamu minimal", "Jumlah tamu maksimal"]);
  const missing: string[] = [];
  for (const file of readdirSync("src/lib/validations").filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !IGNORE.has(f))) {
    const source = readFileSync(`src/lib/validations/${file}`, "utf8")
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join("\n");
    for (const m of source.matchAll(/"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
      const text = (m[1] ?? m[2]).replace(/\\\\/g, "\\").replace(/\\"/g, '"').replace(/\$\{[^}]*\}/g, "3");
      // Hanya kalimat pesan: huruf kapital di awal dan spasi, bukan kode atau path.
      if (!/^[A-Z]/.test(text) || !/ /.test(text) || /^[A-Z_]+$/.test(text) || INTERNAL.has(text)) continue;
      if (/^(use|@\/)/.test(text)) continue;
      // Label argumen ("Teks alternatif") berdiri sendiri; yang dicek adalah kalimat utuhnya.
      if (/^[A-Z][a-z]+( [a-z]+){0,2}$/.test(text) && !/(wajib|tidak|harus|minimal|maksimal)/.test(text)) continue;
      // BK114 tinggal di katalog errors (PAYMENT_METHODS_ERROR), bukan validation.
      if (validationText(T.en.validation, text) === text && dbMessageText(T.en.errors, text, "P0001") === errorText(T.en.errors, "P0001", "P0001")) missing.push(`${file}: ${text}`);
    }
  }
  assert.deepEqual(missing, []);
});
