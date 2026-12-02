import { z } from "zod";

import { LOCALES } from "@/i18n/locales";

export type LocaleResult = { ok: true } | { ok: false; message: string };

type Updater = {
  from(table: "merchants"): {
    update(v: { locale: string }): { eq(col: "id", v: string): PromiseLike<{ error: unknown }> };
  };
};

/** Validasi + simpan; revalidate dan sesi ada di actions.ts supaya ini bisa diuji murni. */
export async function writeLocale(supabase: Updater, userId: string, raw: unknown): Promise<LocaleResult> {
  const parsed = z.enum(LOCALES).safeParse(raw);
  // Teks ini juga ada di validation.localeUnknown; actions.ts menerjemahkannya.
  if (!parsed.success) return { ok: false, message: "Bahasa tidak dikenal." };
  const { error } = await supabase.from("merchants").update({ locale: parsed.data }).eq("id", userId);
  if (error) {
    console.error("[settings/saveLocale] gagal menyimpan bahasa", { userId, error });
    return { ok: false, message: "Gagal menyimpan. Coba lagi." };
  }
  return { ok: true };
}
