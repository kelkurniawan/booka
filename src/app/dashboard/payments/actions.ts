"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { merchantIsDemo } from "@/lib/demo/role";
import { errorText, validationText } from "@/lib/i18n-errors";
import { storeMerchantCredential } from "@/lib/payments/credentials";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { paymentMethodsSchema } from "@/lib/validations/payment-methods";
import type { PaymentProvider } from "@/types/database";

import type { ActionResult, ManualKeyFormState } from "./payment-state";
import { handleSaveManualKey } from "./save-manual-key";

/** Logika di save-manual-key.ts supaya bisa dites; berkas "use server" tidak boleh mengekspor seam. */
export async function saveManualKey(
  _prevState: ManualKeyFormState,
  formData: FormData,
): Promise<ManualKeyFormState> {
  const t = await getTranslations("payments.actions");
  const tv = await getTranslations("validation");
  return handleSaveManualKey(formData, {
    t: (key) => t(key as never),
    v: (message) => validationText(tv, message),
    async getUser() {
      const { data } = await (await createClient()).auth.getUser();
      return data.user;
    },
    createAdminClient,
    isDemoMerchant: (id) => merchantIsDemo(createAdminClient(), id),
    storeCredential: storeMerchantCredential,
    redirectToLogin: () => redirect(ROUTES.login),
    revalidate() {
      revalidatePath(ROUTES.payments);
      revalidatePath(ROUTES.dashboard);
    },
    env: process.env,
  });
}

/** Putuskan koneksi -- menghapus baris payment_connections sekaligus kredensialnya (ON DELETE CASCADE). */
export async function disconnectProvider(
  provider: PaymentProvider,
): Promise<{ ok: boolean; message?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect(ROUTES.login);

  const admin = createAdminClient();
  const { error } = await admin
    .from("payment_connections")
    .delete()
    .eq("merchant_id", user.id)
    // RLS tidak berlaku untuk admin client -- filter ini SATU-SATUNYA yang
    // mencegah merchant memutuskan koneksi merchant lain.
    .eq("provider", provider);

  if (error) {
    return { ok: false, message: (await getTranslations("payments.actions"))("disconnectFailed") };
  }

  revalidatePath(ROUTES.payments);
  revalidatePath(ROUTES.dashboard);
  return { ok: true };
}

/**
 * Simpan metode bayar yang ditawarkan ke pelanggan. Klien sesi: RLS
 * `merchant_settings` yang menjaga kepemilikan, `merchant_id` dari getUser().
 * Hanya metode di `reenabled` (dinyalakan ulang eksplisit oleh merchant)
 * yang dihapus dari `unavailable_methods`; simpan biasa tidak menghapus peringatan.
 */
export async function savePaymentMethods(input: {
  methods: string[];
  defaultMethod: string | null;
  reenabled?: string[];
}): Promise<ActionResult> {
  const parsed = paymentMethodsSchema.safeParse(input);
  // BK114
  if (!parsed.success) return { ok: false, message: errorText(await getTranslations("errors"), "BK114", "BK114") };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(ROUTES.login);

  const { data: row, error: readError } = await supabase
    .from("merchant_settings")
    .select("unavailable_methods")
    .eq("merchant_id", user.id)
    .maybeSingle();
  const saveFailed = (await getTranslations("common.errors"))("saveFailed");
  if (readError || !row) return { ok: false, message: saveFailed };

  const { methods, defaultMethod, reenabled } = parsed.data;
  const { error } = await supabase
    .from("merchant_settings")
    .update({
      payment_methods: methods,
      default_payment_method: defaultMethod,
      unavailable_methods: row.unavailable_methods.filter((m) => !reenabled.includes(m as never)),
    })
    .eq("merchant_id", user.id);
  if (error) return { ok: false, message: saveFailed };

  revalidatePath(ROUTES.payments);
  return { ok: true };
}
