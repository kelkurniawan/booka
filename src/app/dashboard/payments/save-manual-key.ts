import type { z } from "zod";

import type { storeMerchantCredential } from "@/lib/payments/credentials";
import {
  paymentsLiveOnly,
  SANDBOX_BLOCKED_MESSAGE,
  validateKeyEnvironment,
} from "@/lib/payments/environment";
import type { createAdminClient } from "@/lib/supabase/admin";
import { manualKeySchema } from "@/lib/validations/payment-connection";

import type { ManualKeyFormState } from "./payment-state";

/** Seam test: save-manual-key.test.ts menyuntik versi palsu. */
export type SaveManualKeyDeps = {
  /** Penerjemah namespace `payments.actions` (pesan galat tampil di bahasa merchant). */
  /** Menerjemahkan pesan skema Zod untuk bidang formulir; bawaannya teks Indonesia apa adanya. */
  v?: (message: string) => string;
  t: (key: "validationSummary" | "connectionSaveFailed" | "keySaveFailed" | "sandboxBlocked" | "sandboxMismatch") => string;
  getUser: () => Promise<{ id: string } | null>;
  createAdminClient: typeof createAdminClient;
  isDemoMerchant: (merchantId: string) => Promise<boolean>;
  storeCredential: typeof storeMerchantCredential;
  /** Mengalihkan ke halaman masuk; tidak pernah kembali. */
  redirectToLogin: () => never;
  revalidate: () => void;
  env: Record<string, string | undefined>;
};

function toFieldErrors(error: z.ZodError, summary: string, v: (message: string) => string): ManualKeyFormState {
  const fieldErrors: ManualKeyFormState["fieldErrors"] = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (
      key === "provider" ||
      key === "serverKey" ||
      key === "environment" ||
      key === "webhookToken"
    ) {
      fieldErrors[key] ??= v(issue.message);
    }
  }
  return { status: "error", message: summary, fieldErrors };
}

/**
 * Simpan koneksi manual (Server Key yang di-paste merchant). Jalur ini yang
 * benar-benar aktif hari ini -- OAuth Connect (lihat
 * src/app/api/payments/[provider]/connect/route.ts) menunggu kredensial
 * partner Midtrans/Xendit.
 *
 * `createAdminClient()` dipakai karena dua alasan: (1) `authenticated` tidak
 * punya hak INSERT/UPDATE pada `payment_connections` sama sekali (hanya
 * SELECT, lihat supabase/migrations/20260729000100_init_schema.sql), dan
 * (2) menyimpan Server Key butuh RPC yang cuma bisa dipanggil service_role
 * (lihat storeMerchantCredential). `merchant_id` diambil HANYA dari
 * getUser() -- tidak pernah dari form -- supaya merchant tidak bisa
 * menimpa koneksi merchant lain. Koneksi yang baru disimpan juga langsung
 * dijadikan `merchants.active_payment_provider` -- lihat komentar dekat
 * pemanggilannya di bawah.
 */
export async function handleSaveManualKey(
  formData: FormData,
  deps: SaveManualKeyDeps,
): Promise<ManualKeyFormState> {
  const parsed = manualKeySchema.safeParse({
    provider: formData.get("provider"),
    serverKey: formData.get("serverKey"),
    environment: formData.get("environment"),
    // FormData mengembalikan null kalau field tidak dirender sama sekali
    // (MIDTRANS tidak menampilkan input Callback Token) atau "" kalau
    // dirender tapi dikosongkan -- keduanya diperlakukan sama sebagai
    // "tidak diisi", bukan dilempar ke Zod sebagai string kosong.
    webhookToken: formData.get("webhookToken") || undefined,
  });
  if (!parsed.success) return toFieldErrors(parsed.error, deps.t("validationSummary"), deps.v ?? ((m) => m));

  const user = await deps.getUser();
  if (!user) return deps.redirectToLogin();

  const admin = deps.createAdminClient();

  // BK108: kunci uji ditolak di produksi; kunci sandbox berlabel Production juga ditolak.
  const environmentError = validateKeyEnvironment(
    parsed.data.provider,
    parsed.data.serverKey,
    parsed.data.environment,
    paymentsLiveOnly(deps.env, await deps.isDemoMerchant(user.id)),
  );
  if (environmentError) {
    // BK108: validateKeyEnvironment mengembalikan teks Indonesia; dipetakan ke kunci katalog supaya mengikuti bahasa merchant.
    const message = deps.t(environmentError === SANDBOX_BLOCKED_MESSAGE ? "sandboxBlocked" : "sandboxMismatch");
    return { status: "error", message, fieldErrors: { environment: message } };
  }

  const { error: connectionError } = await admin.from("payment_connections").upsert(
    {
      merchant_id: user.id,
      provider: parsed.data.provider,
      provider_account_id: null,
      status: "ACTIVE",
      connection_mode: "MANUAL_KEY",
      environment: parsed.data.environment,
      scope: null,
      token_expires_at: null,
    },
    { onConflict: "merchant_id,provider" },
  );

  if (connectionError) {
    return { status: "error", message: deps.t("connectionSaveFailed") };
  }

  try {
    await deps.storeCredential({
      merchantId: user.id,
      provider: parsed.data.provider,
      accessToken: parsed.data.serverKey,
      webhookToken: parsed.data.webhookToken ?? null,
    });
  } catch {
    return { status: "error", message: deps.t("keySaveFailed") };
  }

  // Koneksi yang baru disimpan/diperbarui jadi provider yang dipakai untuk
  // booking baru -- tanpa ini POST /api/bookings selalu memilih koneksi
  // ACTIVE yang paling lama tersambung, mengabaikan pilihan merchant kalau
  // ia punya lebih dari satu provider ACTIVE (lihat selectActiveConnection
  // di src/lib/payments/select-connection.ts). Kolom ini sengaja TIDAK ada
  // di hak UPDATE `authenticated` (lihat AGENTS.md) -- hanya boleh di-set
  // dari sini lewat admin client, `merchant_id` dari getUser() di atas,
  // bukan dari form.
  const { error: activeProviderError } = await admin
    .from("merchants")
    .update({ active_payment_provider: parsed.data.provider })
    .eq("id", user.id);

  if (activeProviderError) {
    // Tidak fatal untuk keberhasilan menyimpan koneksi/kredensial -- kalau
    // ini gagal, POST /api/bookings tetap jalan lewat fallback
    // earliest-connected, cuma mungkin tidak memilih provider yang baru
    // saja disimpan merchant kalau ia sudah punya koneksi ACTIVE lain yang
    // lebih lama. Dicatat supaya tetap terlihat.
    console.error("[dashboard/payments] gagal menyetel active_payment_provider", {
      merchantId: user.id,
      provider: parsed.data.provider,
      error: activeProviderError,
    });
  }

  deps.revalidate();
  return { status: "success" };
}
