"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import { requireMerchant } from "@/lib/auth/session";
import { errorText, validationText } from "@/lib/i18n-errors";
import { isScopedMediaPath } from "@/lib/media/path";
import { mapOrderError } from "@/lib/orders/errors";
import { expireOrderCheckouts } from "@/lib/orders/expire-checkouts";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  invoiceSettingsSchema,
  menuCategorySchema,
  menuItemSchema,
  orderingSettingsSchema,
  type InvoiceSettingsInput,
  type OrderingSettingsInput,
} from "@/lib/validations/table-order";
import type { CashierChannel, OrderStatus } from "@/types/database";

export type ActionResult = { ok: true } | { ok: false; error: string };

type DbError = { code?: string; message: string } | null;

/** Satu pemetaan untuk semua aksi halaman ini; teks Postgres hanya masuk log. */
async function done(error: DbError, merchantId: string, context: string): Promise<ActionResult> {
  if (!error) {
    revalidatePath(ROUTES.tableOrders);
    return { ok: true };
  }
  if (error.code?.startsWith("BK") || error.code === "55P03") return { ok: false, error: await orderErrorText(error.code) };
  if (error.code === "23514" || error.code === "22P02" || error.code === "23503") {
    return { ok: false, error: (await getTranslations("tableOrders.actions"))("invalidData") };
  }
  console.error(`[pesanan-meja] ${context} gagal`, { merchantId, error });
  return { ok: false, error: await orderErrorText(undefined) };
}

/** Kode stabil dari mapOrderError menjadi teks katalog `errors`; kode tak dikenal jadi ORDER_FAILED. */
async function orderErrorText(code: string | undefined): Promise<string> {
  return errorText(await getTranslations("errors"), mapOrderError(code).code, "ORDER_FAILED");
}

async function zodText(error: { issues: { message: string }[] }): Promise<string> {
  return validationText(await getTranslations("validation"), error.issues[0].message);
}

const invalid = (message: string): ActionResult => ({ ok: false, error: message });
async function notFound(): Promise<ActionResult> {
  return invalid((await getTranslations("tableOrders.actions"))("notFound"));
}

async function session() {
  const { user } = await requireMerchant();
  return { merchantId: user.id, supabase: await createClient() };
}

export async function saveOrderingSettings(input: OrderingSettingsInput): Promise<ActionResult> {
  const parsed = orderingSettingsSchema.safeParse(input);
  if (!parsed.success) return invalid(await zodText(parsed.error));
  const v = parsed.data;
  const { merchantId, supabase } = await session();
  const { data, error } = await supabase
    .from("merchant_settings")
    .update({
      ordering_enabled: v.enabled,
      order_pay_cashier: v.payCashier,
      order_pay_online: v.payOnline,
      order_tax_enabled: v.taxEnabled,
      order_tax_name: v.taxName,
      order_tax_rate: v.taxRate,
      order_tax_inclusive: v.taxInclusive,
    })
    .eq("merchant_id", merchantId)
    .select("merchant_id");
  if (!error && !data?.length) return notFound();
  return done(error, merchantId, "simpan pengaturan");
}

export async function saveInvoiceSettings(input: InvoiceSettingsInput): Promise<ActionResult> {
  const parsed = invoiceSettingsSchema.safeParse(input);
  if (!parsed.success) return invalid(await zodText(parsed.error));
  const v = parsed.data;
  const { merchantId, supabase } = await session();
  const row = {
    business_name: v.businessName,
    address: v.address,
    contact: v.contact,
    tax_id: v.taxId,
    footer_note: v.footerNote,
    number_prefix: v.numberPrefix,
    show_logo: v.showLogo,
  };
  // Bukan upsert: grant UPDATE tidak mencakup merchant_id.
  const updated = await supabase
    .from("merchant_invoice_settings")
    .update(row)
    .eq("merchant_id", merchantId)
    .select("merchant_id");
  if (updated.error || updated.data?.length) return done(updated.error, merchantId, "simpan invoice");
  const { error } = await supabase.from("merchant_invoice_settings").insert({ merchant_id: merchantId, ...row });
  return done(error, merchantId, "simpan invoice");
}

export async function saveCategory(input: { id?: string; name: string }): Promise<ActionResult> {
  const parsed = menuCategorySchema.safeParse(input);
  if (!parsed.success) return invalid(await zodText(parsed.error));
  const { id, name } = parsed.data;
  const { merchantId, supabase } = await session();
  const { error } = id
    ? await supabase.from("menu_categories").update({ name }).eq("id", id).eq("merchant_id", merchantId)
    : await supabase
        .from("menu_categories")
        .insert({ merchant_id: merchantId, name, sort_order: Math.floor(Date.now() / 1000) });
  return done(error, merchantId, "simpan kategori");
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  const { merchantId, supabase } = await session();
  const { error } = await supabase.from("menu_categories").delete().eq("id", id).eq("merchant_id", merchantId);
  return done(error, merchantId, "hapus kategori");
}

export async function saveMenuItem(input: {
  id?: string;
  categoryId: string;
  name: string;
  description?: string;
  price: string | number;
  photoPath?: string | null;
  isAvailable: boolean;
}): Promise<ActionResult> {
  const parsed = menuItemSchema.safeParse(input);
  if (!parsed.success) return invalid(await zodText(parsed.error));
  const v = parsed.data;
  const { merchantId, supabase } = await session();
  if (v.photoPath && !isScopedMediaPath(v.photoPath, merchantId)) return invalid((await getTranslations("tableOrders.actions"))("invalidPhoto"));
  const row = {
    category_id: v.categoryId,
    name: v.name,
    description: v.description,
    price: v.price,
    photo_path: v.photoPath ?? null,
    is_available: v.isAvailable,
  };
  const { error } = v.id
    ? await supabase.from("menu_items").update(row).eq("id", v.id).eq("merchant_id", merchantId)
    : await supabase
        .from("menu_items")
        .insert({ merchant_id: merchantId, ...row, sort_order: Math.floor(Date.now() / 1000) });
  return done(error, merchantId, "simpan menu");
}

export async function setMenuItemAvailable(id: string, isAvailable: boolean): Promise<ActionResult> {
  const { merchantId, supabase } = await session();
  const { error } = await supabase
    .from("menu_items")
    .update({ is_available: isAvailable })
    .eq("id", id)
    .eq("merchant_id", merchantId);
  return done(error, merchantId, "ubah ketersediaan");
}

export async function deleteMenuItem(id: string): Promise<ActionResult> {
  const { merchantId, supabase } = await session();
  const { error } = await supabase.from("menu_items").delete().eq("id", id).eq("merchant_id", merchantId);
  return done(error, merchantId, "hapus menu");
}

export async function createTables(count: number): Promise<ActionResult> {
  const { merchantId, supabase } = await session();
  const { error } = await supabase.rpc("bulk_create_tables", { p_count: Math.trunc(count) || 0 });
  if (!error) revalidatePath(ROUTES.floorPlan);
  return done(error, merchantId, "buat meja");
}

export async function setTableOrdering(tableId: string, active: boolean): Promise<ActionResult> {
  const { merchantId, supabase } = await session();
  const { error } = await supabase.rpc("set_table_ordering", { p_table_id: tableId, p_active: active });
  return done(error, merchantId, "ubah meja");
}

export async function regenerateQr(tableId: string): Promise<ActionResult> {
  const { merchantId, supabase } = await session();
  const { error } = await supabase.rpc("regenerate_table_qr", { p_table_id: tableId });
  return done(error, merchantId, "ganti QR");
}

export async function setOrderStatus(orderId: string, status: OrderStatus): Promise<ActionResult> {
  const { merchantId, supabase } = await session();
  const rpc = () => supabase.rpc("set_order_status", { p_order_id: orderId, p_status: status });
  // Hanya batal yang mematikan tautan gateway; status lain tidak menyentuhnya.
  const error =
    status === "CANCELLED" ? await expireOrderCheckouts(createAdminClient(), merchantId, orderId, rpc) : (await rpc()).error;
  return done(error, merchantId, "ubah status");
}

export async function markOrderPaid(orderId: string, channel: CashierChannel): Promise<ActionResult> {
  const { merchantId, supabase } = await session();
  const error = await expireOrderCheckouts(createAdminClient(), merchantId, orderId, () =>
    supabase.rpc("mark_order_paid_cashier", { p_order_id: orderId, p_channel: channel }),
  );
  return done(error, merchantId, "tandai lunas");
}
