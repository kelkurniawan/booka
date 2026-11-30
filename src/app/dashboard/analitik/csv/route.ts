import { NextResponse } from "next/server";

import { toCsv, type Cell, type CsvSection } from "@/lib/analytics/csv";
import * as load from "@/lib/analytics/load";
import { parseAnalyticsParams, type AnalyticsParams } from "@/lib/analytics/params";
import type { Section } from "@/lib/analytics/types";
import { createClient } from "@/lib/supabase/server";

type Loaders = { [K in keyof typeof LOADER_KEYS]: () => Promise<Section<any>> }; // eslint-disable-line @typescript-eslint/no-explicit-any
const LOADER_KEYS = {
  overview: load.loadOverview,
  revenue: load.loadRevenue,
  loss: load.loadLoss,
  timing: load.loadTiming,
  resources: load.loadResources,
  channels: load.loadChannels,
  orders: load.loadOrders,
  notifications: load.loadNotifications,
  funnel: load.loadFunnel,
};

/** Seam test: route.test.ts menyuntik versi palsu, tanpa DB. */
export type AnalyticsCsvDeps = {
  getUser: () => Promise<{ id: string } | null>;
  getTier: (userId: string) => Promise<string | null>;
  loaders: Loaders;
  now: Date;
};

const json = (status: number, error: string, message: string) => NextResponse.json({ error, message }, { status });

// Hari WIB (UTC+7 tetap) sebagai YYYY-MM-DD.
const day = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
const fileName = (p: AnalyticsParams) => `analitik-${day(Date.parse(p.from))}-${day(Date.parse(p.to) - 1)}.csv`;

const FAILED: Cell[][] = [["Bagian ini gagal dimuat."]];
const rowsOf = (s: Section<unknown>, f: (d: any) => Cell[][]): Cell[][] => (s.ok ? f(s.data) : FAILED); // eslint-disable-line @typescript-eslint/no-explicit-any
const entries = (o: object): Cell[][] => Object.entries(o).map(([k, v]) => [k, v as Cell]);

function build(r: { [K in keyof Loaders]: Section<any> }): CsvSection[] { // eslint-disable-line @typescript-eslint/no-explicit-any
  const S = (title: string, key: keyof Loaders, f: (d: any) => Cell[][]): CsvSection => ({ title, rows: rowsOf(r[key], f) }); // eslint-disable-line @typescript-eslint/no-explicit-any
  return [
    S("Ringkasan periode ini", "overview", (d) => entries(d.current)),
    S("Ringkasan periode sebelumnya", "overview", (d) => entries(d.previous)),
    S("Pendapatan per ember waktu", "revenue", (d) => [
      ["Mulai", "Online", "DP", "Di tempat", "Pesanan meja", "Periode sebelumnya"],
      ...d.buckets.map((b: any) => [b.start, b.online, b.deposit, b.on_site, b.orders, b.previous]), // eslint-disable-line @typescript-eslint/no-explicit-any
    ]),
    S("Metode bayar dan piutang", "revenue", (d) => [...entries(d.methods), ["owed", d.owed], ["owed_count", d.owed_count], ["dp_held", d.dp_held]]),
    S("Alasan batal", "loss", (d) => [["Kategori", "Jumlah"], ...d.cancels.map((c: any) => [c.category, c.n])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("No-show per hari dalam minggu", "loss", (d) => [["Hari (0=Minggu)", "Ditandai", "No-show"], ...d.no_show_by_dow.map((x: any) => [x.dow, x.marked, x.no_show])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Jam ramai", "timing", (d) => [["Hari (0=Minggu)", "Jam", "Jumlah"], ...d.heat.map((x: any) => [x.dow, x.hour, x.n])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Selang pesan ke jadwal", "timing", (d) => [["Selang", "Jumlah"], ...d.lead.map((x: any) => [x.bucket, x.n])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Pelanggan baru dan kembali", "timing", (d) => [["Mulai", "Baru", "Kembali"], ...d.customers.map((x: any) => [x.start, x.new, x.returning])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Layanan", "resources", (d) => [["Layanan", "Pendapatan", "Terkonfirmasi"], ...d.services.map((x: any) => [x.name, x.revenue, x.confirmed])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Keterisian staf", "resources", (d) => [["Staf", "Menit terisi", "Menit tersedia"], ...(d.staff ?? []).map((x: any) => [x.name, x.booked_min, x.available_min])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Keterisian lapangan", "resources", (d) => [["Lapangan", "Menit terisi", "Menit tersedia"], ...(d.courts ?? []).map((x: any) => [x.name, x.booked_min, x.available_min])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Keterisian meja", "resources", (d) => [["Meja", "Menit terisi", "Menit tersedia"], ...(d.tables ?? []).map((x: any) => [x.label, x.booked_min, x.available_min])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Pendapatan per kanal", "channels", (d) => [["Kanal", "Pendapatan"], ...d.revenue_by_channel.map((x: any) => [x.channel, x.revenue])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Klik tautan", "channels", (d) => [["Tautan", "Klik"], ...d.links.map((x: any) => [x.label, x.clicks])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Voucher", "channels", (d) => [
      ["Kode", "Dipakai", "Diskon", "Pendapatan", "Pelanggan baru"],
      ...d.vouchers.map((x: any) => [x.code, x.used, x.discount, x.revenue, x.new_customers]), // eslint-disable-line @typescript-eslint/no-explicit-any
    ]),
    S("Pesanan meja", "orders", (d) => (d ? [...entries({ revenue: d.revenue, count: d.count, tax: d.tax }), ["Item", "Jumlah"], ...d.top_items.map((x: any) => [x.name, x.qty])] : [])), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Notifikasi", "notifications", (d) => [["Kanal", "Terkirim", "Gagal"], ...d.map((x: any) => [x.channel, x.sent, x.failed])]), // eslint-disable-line @typescript-eslint/no-explicit-any
    S("Funnel per kanal", "funnel", (d) => [
      ["Kanal", "Kunjungan", "Booking dibuat", "Dibayar", "Konversi", "Pendapatan"],
      ...d.channels.map((x: any) => [x.channel, x.views, x.booked, x.paid, x.conversion, x.revenue]), // eslint-disable-line @typescript-eslint/no-explicit-any
    ]),
  ];
}

/** Isi GET. Sesi diverifikasi di sini lewat getUser(): matcher proxy tidak boleh jadi satu-satunya penjaga. */
export async function handleAnalyticsCsv(
  sp: Record<string, string | string[] | undefined>,
  deps: AnalyticsCsvDeps,
): Promise<Response> {
  const user = await deps.getUser();
  if (!user) return json(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu.");
  if ((await deps.getTier(user.id)) !== "STUDIO") {
    return json(403, "ANALYTICS_TIER_REQUIRED", "Unduh analitik khusus paket Studio.");
  }

  const p = parseAnalyticsParams(sp, deps.now);
  const keys = Object.keys(deps.loaders) as (keyof Loaders)[];
  // Satu bagian gagal tidak boleh membatalkan unduhan: loader yang melempar dianggap gagal dimuat.
  const settled = await Promise.all(
    keys.map((k) =>
      deps.loaders[k]().catch((): Section<never> => ({ ok: false, code: "ANALYTICS_LOAD_FAILED", message: "Bagian ini gagal dimuat." })),
    ),
  );
  const results = Object.fromEntries(keys.map((k, i) => [k, settled[i]])) as { [K in keyof Loaders]: Section<any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (settled.some((s) => !s.ok && s.code === "ANALYTICS_RANGE_INVALID")) {
    return json(400, "ANALYTICS_RANGE_INVALID", "Rentang analitik tidak valid.");
  }

  return new Response(toCsv(build(results)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName(p)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export async function GET(req: Request) {
  const supabase = await createClient();
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const now = new Date();
  const p = parseAnalyticsParams(sp, now);
  return handleAnalyticsCsv(sp, {
    getUser: async () => (await supabase.auth.getUser()).data.user,
    getTier: async (id) => {
      const { data } = await supabase.from("merchants").select("subscription_tier").eq("id", id).maybeSingle();
      return data?.subscription_tier ?? null;
    },
    loaders: Object.fromEntries(Object.entries(LOADER_KEYS).map(([k, f]) => [k, () => f(supabase, p)])) as Loaders,
    now,
  });
}
