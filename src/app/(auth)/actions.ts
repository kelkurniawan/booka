"use server";

import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { z } from "zod";

import authId from "../../../messages/id/auth.json";

import { isLeakedPassword } from "@/lib/auth/leaked-password";
import { demoAccountGuard } from "@/lib/demo/role";
import { serverEnv } from "@/lib/env/server";
import { ROUTES, sanitizeRedirect } from "@/lib/routes";
import type { AuthState } from "./auth-state";
import { createClient } from "@/lib/supabase/server";
import {
  emailSchema,
  newPasswordSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/validations/auth";

type T = Awaited<ReturnType<typeof getTranslations<"auth">>>;

// Skema Zod menghasilkan teks Indonesia (src/lib/validations/auth.ts); kuncinya dicari dari katalog id
// lalu diterjemahkan ke bahasa permintaan. Teks yang tidak dikenal diteruskan apa adanya.
const VALIDATION_KEY = new Map(Object.entries(authId.validation).map(([key, text]) => [text, key]));

async function authT(): Promise<T> {
  return getTranslations("auth");
}

function toFieldErrors(error: z.ZodError, t: T): AuthState {
  const fieldErrors: AuthState["fieldErrors"] = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (key === "email" || key === "password" || key === "confirmPassword") {
      const catalogKey = VALIDATION_KEY.get(issue.message);
      fieldErrors[key] ??= catalogKey ? t(`validation.${catalogKey}` as "validation.emailRequired") : issue.message;
    }
  }
  return { status: "error", fieldErrors };
}

function callbackUrl(next: string) {
  return `${serverEnv().appUrl}${ROUTES.authCallback}?next=${encodeURIComponent(next)}`;
}

/* -------------------------------------------------------------------------- */
/* Daftar                                                                      */
/* -------------------------------------------------------------------------- */

export async function signUpWithPassword(
  _prevState: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const t = await authT();
  const parsed = signUpSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) return toFieldErrors(parsed.error, t);

  if (await isLeakedPassword(parsed.data.password)) {
    return { status: "error", fieldErrors: { password: t("validation.passwordLeaked") } };
  }

  const next = sanitizeRedirect(formData.get("next")?.toString() ?? null, ROUTES.onboarding);
  const supabase = await createClient();

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { emailRedirectTo: callbackUrl(next) },
  });

  if (error) {
    if (error.status === 429) {
      return {
        status: "error",
        message: t("errors.tooMany"),
      };
    }

    // Email sudah terdaftar (422 user_already_exists).
    //
    // Ini HANYA muncul saat konfirmasi email dimatikan. Dengan konfirmasi
    // menyala, Supabase menyembunyikannya: sign-up untuk email yang sudah ada
    // dijawab sukses palsu dengan `identities` kosong (ditangani di bawah),
    // supaya halaman ini tidak bisa dipakai menebak siapa saja yang punya
    // akun. Saat Supabase sendiri sudah membocorkannya lewat 422, menahan
    // informasi itu di UI tidak menambah keamanan apa pun — yang tersisa cuma
    // pengguna kebingungan disuruh "coba lagi sebentar lagi" untuk keadaan
    // yang tidak akan pernah berubah dengan menunggu.
    if (error.status === 422 || error.code === "user_already_exists") {
      return {
        status: "error",
        message: t("errors.emailTaken"),
        fieldErrors: { email: t("errors.emailTakenField") },
      };
    }

    return { status: "error", message: t("errors.signUpFailed") };
  }

  // Ketika konfirmasi email aktif, Supabase mengembalikan user tanpa sesi.
  // Untuk email yang sudah terdaftar, `identities` dikosongkan alih-alih
  // melempar error — supaya halaman ini tidak bisa dipakai menebak siapa saja
  // yang punya akun. Kedua kasus sengaja menampilkan layar yang sama.
  if (!data.session) {
    return { status: "confirm" };
  }

  redirect(next);
}

/* -------------------------------------------------------------------------- */
/* Masuk                                                                       */
/* -------------------------------------------------------------------------- */

export async function signInWithPassword(
  _prevState: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const t = await authT();
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) return toFieldErrors(parsed.error, t);

  const next = sanitizeRedirect(formData.get("next")?.toString() ?? null);
  const supabase = await createClient();

  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    if (error.status === 429) {
      return {
        status: "error",
        message: t("errors.tooMany"),
      };
    }
    // Pesannya sengaja tidak membedakan email tidak terdaftar dari password
    // salah.
    return { status: "error", message: t("errors.wrongCredentials") };
  }

  redirect(next);
}

export async function signInWithMagicLink(
  _prevState: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const t = await authT();
  const parsed = emailSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return toFieldErrors(parsed.error, t);

  const next = sanitizeRedirect(formData.get("next")?.toString() ?? null);
  const supabase = await createClient();

  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { emailRedirectTo: callbackUrl(next) },
  });

  if (error) {
    return {
      status: "error",
      message:
        error.status === 429
          ? t("errors.tooMany")
          : t("errors.magicFailed"),
    };
  }

  return { status: "sent" };
}

/** Memulai alur OAuth Google dan mengarahkan browser ke halaman consent. */
export async function signInWithGoogle(formData: FormData): Promise<void> {
  const next = sanitizeRedirect(formData.get("next")?.toString() ?? null);
  const supabase = await createClient();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callbackUrl(next) },
  });

  if (error || !data.url) {
    redirect(`${ROUTES.login}?error=oauth`);
  }

  redirect(data.url);
}

/* -------------------------------------------------------------------------- */
/* Pemulihan password                                                          */
/* -------------------------------------------------------------------------- */

export async function requestPasswordReset(
  _prevState: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const t = await authT();
  const parsed = emailSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return toFieldErrors(parsed.error, t);

  const supabase = await createClient();

  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: callbackUrl(ROUTES.resetPassword),
  });

  // Kegagalan selain rate limit tetap dilaporkan sebagai berhasil: membedakan
  // "email tidak terdaftar" dari "email terkirim" akan membocorkan daftar
  // pengguna.
  if (error?.status === 429) {
    return {
      status: "error",
      message: t("errors.tooMany"),
    };
  }

  return { status: "sent" };
}

export async function updatePassword(
  _prevState: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const t = await authT();
  const parsed = newPasswordSchema.safeParse({
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) return toFieldErrors(parsed.error, t);

  const supabase = await createClient();

  // Sesi di sini berasal dari tautan pemulihan di email. Tanpa sesi, tautannya
  // sudah kedaluwarsa atau pernah dipakai.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      status: "error",
      message: t("errors.linkExpired"),
    };
  }

  // BK118: kata sandi di akun demo membuat sesinya bisa dipakai di luar panel pemilik.
  const lock = await demoAccountGuard(supabase, user.id);
  if (lock) {
    return {
      status: "error",
      message: lock === "BK118" ? t("errors.demoLocked") : t("errors.saveFailed"),
    };
  }

  if (await isLeakedPassword(parsed.data.password)) {
    return { status: "error", fieldErrors: { password: t("validation.passwordLeaked") } };
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });

  if (error) {
    return {
      status: "error",
      message: t("errors.saveFailed"),
    };
  }

  redirect(ROUTES.dashboard);
}
