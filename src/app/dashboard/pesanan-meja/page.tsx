import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireMerchant } from "@/lib/auth/session";
import { loadBoard } from "@/lib/orders/load";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

import { OrderBoard } from "./board";
import { InvoiceList } from "./invoice-list";
import { MenuTab } from "./menu-tab";
import { SettingsTab } from "./settings-tab";
import { TablesTab } from "./tables-tab";

export const metadata: Metadata = { title: "Pesanan meja" };

const TABS = [
  { tab: "pesanan", label: "Pesanan" },
  { tab: "menu", label: "Menu" },
  { tab: "meja", label: "Meja dan QR" },
  { tab: "invoice", label: "Invoice" },
  { tab: "pengaturan", label: "Pengaturan" },
] as const;

type Tab = (typeof TABS)[number]["tab"];

export default async function TableOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string }>;
}) {
  const params = await searchParams;
  const { user, merchant } = await requireMerchant();
  const supabase = await createClient();

  const { data: settings, error: settingsError } = await supabase
    .from("merchant_settings")
    .select(
      "ordering_enabled, order_pay_cashier, order_pay_online, order_tax_enabled, order_tax_name, order_tax_rate, order_tax_inclusive",
    )
    .eq("merchant_id", user.id)
    .maybeSingle();
  if (settingsError || !settings) {
    console.error("[pesanan-meja] gagal memuat pengaturan", { merchantId: user.id, error: settingsError });
    throw new Error("Gagal memuat pengaturan pesanan meja.");
  }

  // Belum dinyalakan: mulai dari pengaturan.
  const tab: Tab = TABS.find((t) => t.tab === params.tab)?.tab ?? (settings.ordering_enabled ? "pesanan" : "pengaturan");

  return (
    <>
      <PageHeader title="Pesanan meja" description="Tamu memindai QR di meja, memesan, lalu memantau pesanannya." />
      {merchant.subscription_tier === "STARTER" ? (
        <Alert>
          <AlertTitle>Paket Pro atau Studio</AlertTitle>
          <AlertDescription>Anda bisa menyiapkan menu dan meja, tetapi pesanan belum bisa dinyalakan.</AlertDescription>
        </Alert>
      ) : null}
      <nav aria-label="Bagian pesanan meja" data-tour="table-orders-tabs" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <ul className="flex min-w-max gap-5 border-b">
          {TABS.map((t) => (
            <li key={t.tab}>
              <Link
                href={`${ROUTES.tableOrders}?tab=${t.tab}`}
                aria-current={t.tab === tab ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex h-11 items-center border-b-2 text-sm whitespace-nowrap",
                  t.tab === tab
                    ? "border-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground border-transparent",
                )}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <TabContent tab={tab} merchantId={user.id} settings={settings} query={params.q ?? ""} />
    </>
  );
}

async function TabContent({
  tab,
  merchantId,
  settings,
  query,
}: {
  tab: Tab;
  merchantId: string;
  settings: React.ComponentProps<typeof SettingsTab>["settings"];
  query: string;
}) {
  const supabase = await createClient();

  if (tab === "pesanan") {
    // Pembatalan pesanan online yang kedaluwarsa tidak menunggu cron harian.
    const { error } = await createAdminClient().rpc("expire_table_orders", { p_merchant_id: merchantId });
    if (error) console.error("[pesanan-meja] kedaluwarsa gagal", { merchantId, error });
    const board = await loadBoard(supabase, merchantId);
    return <OrderBoard {...board} />;
  }

  if (tab === "menu") {
    const [categories, items] = await Promise.all([
      supabase.from("menu_categories").select("*").eq("merchant_id", merchantId).order("sort_order").order("name"),
      supabase.from("menu_items").select("*").eq("merchant_id", merchantId).order("sort_order").order("name"),
    ]);
    if (categories.error || items.error) throw new Error("Gagal memuat menu.");
    return <MenuTab merchantId={merchantId} categories={categories.data} items={items.data} />;
  }

  if (tab === "meja") {
    const [areas, tables] = await Promise.all([
      supabase.from("dining_areas").select("id, name").eq("merchant_id", merchantId),
      supabase
        .from("dining_tables")
        .select("id, area_id, name, qr_token, ordering_active")
        .eq("merchant_id", merchantId)
        .order("sort_order")
        .order("name"),
    ]);
    if (areas.error || tables.error) throw new Error("Gagal memuat meja.");
    const areaName = new Map(areas.data.map((a) => [a.id, a.name]));
    return (
      <TablesTab
        tables={tables.data.map((t) => ({
          id: t.id,
          name: t.name,
          areaName: areaName.get(t.area_id) ?? "",
          qrToken: t.qr_token,
          active: t.ordering_active,
        }))}
      />
    );
  }

  if (tab === "invoice") return <InvoiceList merchantId={merchantId} query={query} />;

  const [connections, invoice] = await Promise.all([
    supabase
      .from("payment_connections")
      .select("provider", { count: "exact", head: true })
      .eq("merchant_id", merchantId)
      .eq("status", "ACTIVE"),
    supabase.from("merchant_invoice_settings").select("*").eq("merchant_id", merchantId).maybeSingle(),
  ]);
  if (invoice.error) throw new Error("Gagal memuat pengaturan invoice.");
  return <SettingsTab settings={settings} hasGateway={(connections.count ?? 0) > 0} invoice={invoice.data} />;
}
