import errorsId from "../../messages/id/errors.json";
import validationId from "../../messages/id/validation.json";

/**
 * Pesan galat dan validasi untuk merchant, diterjemahkan saat ditampilkan.
 *
 * Skema Zod dan peta galat tetap menghasilkan teks Indonesia (dipakai juga oleh respons API dan
 * halaman pengunjung, yang di rilis 1 selalu Indonesia). Katalog `validation` dan `errors`
 * memuat teks yang sama persis di `id`; fungsi di sini mencari kunci katalog dari teks Indonesia
 * itu lalu menerjemahkannya. Teks yang tidak dikenal tidak pernah menjadi teks mentah Postgres:
 * pemanggil memberi kunci cadangan.
 */

/** Penerjemah next-intl untuk satu namespace; kunci dilonggarkan supaya `validation` dan `errors` sama-sama diterima. */
export type Translator = {
  (key: never, values?: never): string;
  has(key: never): boolean;
};

type Values = Record<string, string | number>;
type Call = (key: string, values?: Values) => string;
type Has = (key: string) => boolean;

const call = (t: Translator, key: string, values?: Values) => (t as unknown as Call)(key, values);

/** Kode SQLSTATE yang memakai kalimat kode lain. */
const ALIAS: Record<string, string> = { "55P03": "BUSY", "23514": "22023" };

/**
 * Teks galat untuk satu kode: `errors.<kode>` bila ada di katalog, selain itu `errors.<fallbackKey>`.
 * Kunci cadangan wajib ada di katalog. Kode datang dari Postgres atau RPC, jadi bentuknya dijaga.
 */
export function errorText(t: Translator, code: string | null | undefined, fallbackKey: string): string {
  const key = code ? (ALIAS[code] ?? code) : "";
  const known = /^[A-Za-z0-9_]+$/.test(key) && key !== "db" && (t as unknown as { has: Has }).has(key);
  return call(t, known ? key : fallbackKey);
}

type Entry = { key: string; names: string[]; pattern: RegExp; literalLength: number };
export type Index = { exact: Map<string, string>; patterns: Entry[] };

/** Batas parameter yang lebih ketat daripada "apa saja"; mencegah param di depan menelan param berikutnya. */
const PARAM_PATTERN: Record<string, string> = {
  start: "\\d{1,2}[.:]\\d{2}",
  end: "\\d{1,2}[.:]\\d{2}",
  rule: "\\d+",
  min: "[\\d.,]+",
  max: "[\\d.,]+",
};

const ARGUMENT = /\{\s*(\w+)\s*(?:,[^{}]*)?\}/g;

function leaves(value: unknown, prefix = ""): [string, string][] {
  if (typeof value === "string") return [[prefix.slice(0, -1), value]];
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => leaves(child, `${prefix}${key}.`));
}

export function buildIndex(catalog: unknown): Index {
  const exact = new Map<string, string>();
  const patterns: Entry[] = [];
  for (const [key, text] of leaves(catalog)) {
    const names = [...text.matchAll(ARGUMENT)].map((m) => m[1]);
    if (names.length === 0) {
      exact.set(text, key);
      continue;
    }
    const literals = text.split(ARGUMENT).filter((_, i) => i % 2 === 0);
    const source = literals
      .map((literal, i) => literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (i < names.length ? `(${PARAM_PATTERN[names[i]] ?? ".+?"})` : ""))
      .join("");
    patterns.push({ key, names, pattern: new RegExp(`^${source}$`, "s"), literalLength: literals.join("").length });
  }
  patterns.sort((a, b) => b.literalLength - a.literalLength);
  return { exact, patterns };
}

export const INDEXES = { validation: buildIndex(validationId), errors: buildIndex(errorsId) } as const;
const DAY_NAMES = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

/** "1.000" atau "100.000.000" (id-ID) menjadi angka supaya ICU memformatnya sesuai bahasa; selain itu apa adanya. */
function toValue(name: string, raw: string): string | number {
  if ((name === "min" || name === "max") && /^\d{1,3}(\.\d{3})*$|^\d+$/.test(raw)) return Number(raw.replace(/\./g, ""));
  return raw;
}

/** "Senin, Selasa dan Rabu" menjadi daftar hari dalam bahasa penerjemah. */
function translateDays(t: Translator, list: string): string {
  const names = list.split(/, | dan /).map((day) => {
    const index = DAY_NAMES.indexOf(day);
    return index === -1 ? day : call(t, `days.${index + 1}`);
  });
  if (names.length < 2) return names[0] ?? list;
  return names.slice(0, -1).join(call(t, "daysSeparator")) + call(t, "daysAnd") + names[names.length - 1];
}

export function localize(t: Translator, index: Index, message: string): string | null {
  const direct = index.exact.get(message);
  if (direct) return call(t, direct);
  for (const entry of index.patterns) {
    const match = entry.pattern.exec(message);
    if (!match) continue;
    const values: Values = {};
    entry.names.forEach((name, i) => (values[name] = toValue(name, match[i + 1])));
    if (typeof values.days === "string") values.days = translateDays(t, values.days);
    return call(t, entry.key, values);
  }
  return null;
}

/**
 * Menerjemahkan pesan skema Zod, pesan validasi berkas, atau teks galat API merchant (teks Indonesia
 * dari `validation.json`). Pesan yang tidak ada di katalog dikembalikan apa adanya, kecuali ada
 * `fallback`.
 */
export function validationText(t: Translator, message: string, fallback?: string): string {
  return localize(t, INDEXES.validation, message) ?? fallback ?? message;
}

/**
 * Pesan trigger database (P0001) yang dikenal, misalnya batas paket. Teks yang tidak dikenal tidak
 * pernah diteruskan: hasilnya `errors.<fallbackKey>`.
 */
export function dbMessageText(t: Translator, message: string | null | undefined, fallbackKey = "P0001"): string {
  return (message ? localize(t, INDEXES.errors, message) : null) ?? call(t, fallbackKey);
}
