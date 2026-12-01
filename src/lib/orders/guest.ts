import "server-only";

import { cache } from "react";

import { createAdminClient } from "@/lib/supabase/admin";
import { resolveTheme } from "@/lib/theme/resolve";
import type { Invoice, MerchantTheme, OrderPayment, SubscriptionTier } from "@/types/database";

import { ORDER_COLUMNS, type OrderWithDetails } from "./load";
import { taxFromSettings } from "./totals";

/**
 * Pembacaan halaman tamu. Tamu tidak login, jadi memakai service role; yang
 * mengunci baris adalah token di URL, dan setiap query lanjutan difilter
 * `merchant_id` dari baris yang ditemukan.
 */

export const QR_TOKEN = /^[0-9a-f]{32}$/;
export const ORDER_TOKEN = /^[0-9a-f]{48}$/;

type MerchantRow = {
  username: string | null;
  full_name: string | null;
  subscription_tier: SubscriptionTier;
  is_demo: boolean;
  merchant_themes?: MerchantTheme | MerchantTheme[] | null;
};

function fail(context: string, error: unknown): never {
  console.error(`[meja] gagal memuat ${context}`, { error });
  throw new Error(`Gagal memuat ${context}.`);
}

async function loadMerchant(merchantId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("merchants")
    .select("username, full_name, subscription_tier, is_demo, merchant_themes(*)")
    .eq("id", merchantId)
    .maybeSingle<MerchantRow>();
  if (error || !data) fail("merchant", error);
  const themes = Array.isArray(data.merchant_themes) ? data.merchant_themes[0] : data.merchant_themes;
  return {
    name: data.full_name ?? data.username ?? "Restoran",
    tier: data.subscription_tier,
    theme: resolveTheme(data.subscription_tier, themes ?? null),
    isDemo: data.is_demo,
  };
}

async function loadMethods(merchantId: string) {
  const admin = createAdminClient();
  const [settings, connections] = await Promise.all([
    admin
      .from("merchant_settings")
      .select(
        "ordering_enabled, order_pay_cashier, order_pay_online, order_tax_enabled, order_tax_name, order_tax_rate, order_tax_inclusive",
      )
      .eq("merchant_id", merchantId)
      .maybeSingle(),
    admin
      .from("payment_connections")
      .select("provider", { count: "exact", head: true })
      .eq("merchant_id", merchantId)
      .eq("status", "ACTIVE"),
  ]);
  if (settings.error || !settings.data) fail("pengaturan pesanan", settings.error);
  if (connections.error) fail("koneksi pembayaran", connections.error);
  return {
    settings: settings.data,
    cashier: settings.data.order_pay_cashier,
    online: settings.data.order_pay_online && (connections.count ?? 0) > 0,
  };
}

export const loadTableMenu = cache(async (qrToken: string) => {
  if (!QR_TOKEN.test(qrToken)) return null;
  const admin = createAdminClient();
  const { data: table, error } = await admin
    .from("dining_tables")
    .select("merchant_id, name, ordering_active")
    .eq("qr_token", qrToken)
    .maybeSingle();
  if (error) fail("meja", error);
  if (!table) return null;

  const [merchant, methods, categories, items] = await Promise.all([
    loadMerchant(table.merchant_id),
    loadMethods(table.merchant_id),
    admin
      .from("menu_categories")
      .select("id, name")
      .eq("merchant_id", table.merchant_id)
      .order("sort_order")
      .order("name"),
    admin
      .from("menu_items")
      .select("id, category_id, name, description, price, photo_path, is_available")
      .eq("merchant_id", table.merchant_id)
      .order("sort_order")
      .order("name"),
  ]);
  if (categories.error || items.error) fail("menu", categories.error ?? items.error);

  return {
    tableName: table.name,
    merchantName: merchant.name,
    theme: merchant.theme,
    isDemo: merchant.isDemo,
    open:
      methods.settings.ordering_enabled &&
      table.ordering_active &&
      merchant.tier !== "STARTER" &&
      (methods.cashier || methods.online),
    cashier: methods.cashier,
    online: methods.online,
    tax: taxFromSettings(methods.settings),
    categories: categories.data,
    items: items.data,
  };
});

export type TableMenu = NonNullable<Awaited<ReturnType<typeof loadTableMenu>>>;

export const loadGuestOrder = cache(async (token: string) => {
  if (!ORDER_TOKEN.test(token)) return null;
  const admin = createAdminClient();
  const found = await admin.from("orders").select("merchant_id").eq("access_token", token).maybeSingle();
  if (found.error) fail("pesanan", found.error);
  if (!found.data) return null;
  const merchantId = found.data.merchant_id;

  const expired = await admin.rpc("expire_table_orders", { p_merchant_id: merchantId });
  if (expired.error) console.error("[meja] kedaluwarsa gagal", { merchantId, error: expired.error });

  const { data: order, error } = await admin
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("access_token", token)
    .eq("merchant_id", merchantId)
    .maybeSingle();
  if (error || !order) fail("pesanan", error);

  const [merchant, methods, items, invoice, payments, table] = await Promise.all([
    loadMerchant(merchantId),
    loadMethods(merchantId),
    admin.from("order_items").select("*").eq("merchant_id", merchantId).eq("order_id", order.id).order("position"),
    admin.from("invoices").select("*").eq("merchant_id", merchantId).eq("order_id", order.id).maybeSingle(),
    admin.from("order_payments").select("*").eq("merchant_id", merchantId).eq("order_id", order.id),
    order.table_id
      ? admin.from("dining_tables").select("qr_token").eq("merchant_id", merchantId).eq("id", order.table_id).maybeSingle()
      : null,
  ]);
  if (items.error || invoice.error || payments.error) {
    fail("rincian pesanan", items.error ?? invoice.error ?? payments.error);
  }

  const details: OrderWithDetails = {
    ...order,
    items: items.data,
    invoiceId: invoice.data?.id ?? null,
    hasDuplicate: payments.data.some((p: OrderPayment) => p.status === "DUPLICATE"),
  };
  return {
    order: details,
    invoice: invoice.data as Invoice | null,
    payment: payments.data.find((p) => p.id === invoice.data?.payment_id) ?? null,
    merchantName: merchant.name,
    theme: merchant.theme,
    isDemo: merchant.isDemo,
    canPayCashier: methods.cashier,
    canPayOnline: methods.online,
    menuQr: table?.data?.qr_token ?? null,
  };
});
