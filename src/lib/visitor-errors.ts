import { NextResponse } from "next/server";
import { createTranslator } from "use-intl/core";

import errorsEn from "../../messages/en/errors.json";
import validationEn from "../../messages/en/validation.json";
import visitorErrorsEn from "../../messages/en/visitorErrors.json";
import visitorErrorsId from "../../messages/id/visitorErrors.json";
import type { VisitorLocale } from "@/i18n/locales";
import { buildIndex, INDEXES, localize, type Index, type Translator } from "./i18n-errors";

/**
 * Pesan galat API publik dalam bahasa pengunjung. Rute dan peta galat tetap menghasilkan teks
 * Indonesia (id byte-identik dengan sebelumnya); untuk en teks itu dicari di katalog lalu
 * diterjemahkan, seperti validationText untuk merchant. Urutan katalog: `visitorErrors` (teks khusus
 * rute publik), `errors` (peta kode booking dan pesanan meja), `validation` (pesan Zod).
 */
const en = (namespace: string, messages: unknown) =>
  createTranslator({ locale: "en", messages: { [namespace]: messages }, namespace } as never) as unknown as Translator;

const CHAIN: [Index, Translator][] = [
  [buildIndex(visitorErrorsId), en("visitorErrors", visitorErrorsEn)],
  [INDEXES.errors, en("errors", errorsEn)],
  [INDEXES.validation, en("validation", validationEn)],
];

/** Teks yang tidak ada di katalog dikembalikan apa adanya; tidak pernah membuat teks baru dari masukan. */
export function visitorErrorText(locale: VisitorLocale, message: string): string {
  if (locale === "id") return message;
  for (const [index, t] of CHAIN) {
    const text = localize(t, index, message);
    if (text) return text;
  }
  return message;
}

/**
 * Menerjemahkan `error` dan `message` (string tingkat atas) respons JSON. Kode stabil (`code`, atau
 * `error` berisi kode seperti "BK091") tidak cocok dengan teks katalog mana pun, jadi tidak berubah;
 * status dan header tetap. Untuk id respons dikembalikan apa adanya.
 */
export async function localizeResponse<T extends Response>(response: T, locale: VisitorLocale): Promise<T> {
  if (locale === "id" || !response.headers.get("content-type")?.includes("application/json")) return response;
  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    // Body rusak: kirim apa adanya, galat bahasa tidak boleh mengubah respons.
    return response;
  }
  if (!body || typeof body !== "object") return response;
  const fields = body as Record<string, unknown>;
  const next = { ...fields };
  for (const key of ["error", "message"] as const) {
    if (typeof fields[key] === "string") next[key] = visitorErrorText(locale, fields[key]);
  }
  if (next.error === fields.error && next.message === fields.message) return response;
  return NextResponse.json(next, { status: response.status, headers: response.headers }) as unknown as T;
}
