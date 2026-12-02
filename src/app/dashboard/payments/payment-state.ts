/**
 * Bentuk state form Server Key manual, dipisah dari `actions.ts`.
 *
 * File bertanda "use server" hanya boleh mengekspor async function -- lihat
 * catatan yang sama di src/app/dashboard/services/service-state.ts.
 */

type FieldName = "provider" | "serverKey" | "environment" | "webhookToken";

export type ManualKeyFormState = {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Partial<Record<FieldName, string>>;
};

export const INITIAL_MANUAL_KEY_FORM_STATE: ManualKeyFormState = { status: "idle" };

/** Nama gateway adalah merek, sama di semua bahasa; deskripsinya ada di katalog `payments.provider.description`. */
export const PROVIDER_META: Record<"MIDTRANS" | "XENDIT", { name: string }> = {
  MIDTRANS: { name: "Midtrans" },
  XENDIT: { name: "Xendit" },
};

/** Kode metode bayar (`va_bca`) -> kunci katalog `payments.methods.vaBca`. */
export const methodKey = (method: string) => method.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());

export type ActionResult = { ok: boolean; message?: string };
