"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import type { z } from "zod";

import { demoAccountGuard } from "@/lib/demo/role";
import { errorText, validationText, type Translator } from "@/lib/i18n-errors";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { settingsSchema } from "@/lib/validations/merchant";

import { writeLocale, type LocaleResult } from "./save-locale";
import type { SettingsFormState } from "./settings-state";

function toFieldErrors(error: z.ZodError, summary: string, tv: Translator): SettingsFormState {
  const fieldErrors: SettingsFormState["fieldErrors"] = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (
      key === "full_name" ||
      key === "bio" ||
      key === "whatsapp_number" ||
      key === "username"
    ) {
      fieldErrors[key] ??= validationText(tv, issue.message);
    }
  }
  return { status: "error", message: summary, fieldErrors };
}

/**
 * Simpan seluruh profil (nama, bio, WhatsApp, username) sekaligus.
 *
 * `subscription_tier` dan `active_payment_provider` sengaja TIDAK ada di
 * payload -- keduanya tidak di-GRANT untuk role `authenticated` (lihat
 * supabase/migrations/20260729000100_init_schema.sql), jadi mencoba
 * menulisnya hanya akan ditolak Postgres.
 */
export async function updateSettings(
  _prevState: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  const t = await getTranslations("settings.actions");
  const parsed = settingsSchema.safeParse({
    full_name: formData.get("full_name"),
    bio: formData.get("bio") ?? "",
    whatsapp_number: formData.get("whatsapp_number"),
    username: formData.get("username"),
  });
  if (!parsed.success) return toFieldErrors(parsed.error, t("validationSummary"), await getTranslations("validation"));

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect(ROUTES.login);

  // BK118: username akun demo dipakai panel pemilik dan dicadangkan; tidak bisa diganti dari sesi demo.
  const lock = await demoAccountGuard(supabase, user.id, parsed.data.username);
  if (lock === "BK118") {
    const locked = errorText(await getTranslations("errors"), "BK118", "BK118");
    return { status: "error", message: locked, fieldErrors: { username: locked } };
  }
  if (lock) return { status: "error", message: t("saveProfileFailed") };

  const { error } = await supabase
    .from("merchants")
    .update({
      full_name: parsed.data.full_name,
      bio: parsed.data.bio,
      whatsapp_number: parsed.data.whatsapp_number,
      username: parsed.data.username,
    })
    // RLS sudah membatasi ke merchant pemilik, tapi filter eksplisit ini
    // membuat maksudnya jelas terbaca di kode dan bukan hanya bergantung
    // pada policy database.
    .eq("id", user.id);

  if (error) {
    // BK118 dari trigger reject_demo_username_change: lapis data penjaga di atas.
    if (error.code === "BK118") {
      const locked = errorText(await getTranslations("errors"), "BK118", "BK118");
      return { status: "error", message: locked, fieldErrors: { username: locked } };
    }
    // 23505 unique_violation -- username sudah dipakai merchant lain.
    if (error.code === "23505") {
      return {
        status: "error",
        message: t("usernameTaken"),
        fieldErrors: { username: t("usernameTakenField") },
      };
    }
    // 23514 check_violation -- dipakai trigger reject_reserved_username
    // (dan constraint format lain kalau validasi Zod di atas kebetulan lolos
    // padahal database menolak).
    if (error.code === "23514") {
      return {
        status: "error",
        message: t("usernameUnusable"),
        fieldErrors: { username: t("usernameReserved") },
      };
    }
    return { status: "error", message: t("saveProfileFailed") };
  }

  revalidatePath(ROUTES.settings);
  revalidatePath(ROUTES.dashboard);
  return { status: "success" };
}

/** Simpan bahasa dashboard lalu render ulang seluruh layout dalam bahasa baru. */
export async function saveLocale(locale: string): Promise<LocaleResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(ROUTES.login);

  // Klien asli terlalu dalam untuk dicocokkan ke tipe struktural Updater (TS2589); pola sama dengan session.ts.
  const result = await writeLocale(supabase as never, user.id, locale);
  if (result.ok) revalidatePath("/", "layout");
  // Pesan galat writeLocale Indonesia; diterjemahkan di sini ("Gagal menyimpan. Coba lagi." ada di common.errors.saveFailed).
  if (!result.ok) {
    const tv = await getTranslations("validation");
    const known = validationText(tv, result.message, "");
    return { ok: false, message: known || (await getTranslations("common.errors"))("saveFailed") };
  }
  return result;
}
