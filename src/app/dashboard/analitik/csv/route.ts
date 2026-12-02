import { getTranslations } from "next-intl/server";
import { NextResponse } from "next/server";

import { DAY_LONG } from "@/lib/analytics/view";
import { toCsv, type Cell, type CsvSection } from "@/lib/analytics/csv";
import * as load from "@/lib/analytics/load";
import { parseAnalyticsParams, type AnalyticsParams } from "@/lib/analytics/params";
import type { summarizeFunnel } from "@/lib/analytics/funnel";
import type { Channels, Loss, Notifications, Orders, Overview, Resources, Revenue, Section, Timing } from "@/lib/analytics/types";
import { errorText } from "@/lib/i18n-errors";
import { createClient } from "@/lib/supabase/server";

type Funnel = ReturnType<typeof summarizeFunnel>;
type Data = {
  overview: Overview;
  revenue: Revenue;
  loss: Loss;
  timing: Timing;
  resources: Resources;
  channels: Channels;
  orders: Orders;
  notifications: Notifications;
  funnel: Funnel;
};
type Loaders = { [K in keyof Data]: () => Promise<Section<Data[K]>> };
type Results = { [K in keyof Data]: Section<Data[K]> };

const bindLoaders = (sb: Parameters<typeof load.loadOverview>[0], p: AnalyticsParams): Loaders => ({
  overview: () => load.loadOverview(sb, p),
  revenue: () => load.loadRevenue(sb, p),
  loss: () => load.loadLoss(sb, p),
  timing: () => load.loadTiming(sb, p),
  resources: () => load.loadResources(sb, p),
  channels: () => load.loadChannels(sb, p),
  orders: () => load.loadOrders(sb, p),
  notifications: () => load.loadNotifications(sb, p),
  funnel: () => load.loadFunnel(sb, p),
});

/** Seam test: route.test.ts menyuntik versi palsu, tanpa DB. */
export type AnalyticsCsvDeps = {
  getUser: () => Promise<{ id: string } | null>;
  /** Melempar bila cek paket gagal (beda dari paket bukan Studio). */
  getTier: (userId: string) => Promise<string | null>;
  /** Fungsi dari params, supaya satu hasil parse menggerakkan loader dan nama berkas. */
  loaders: (p: AnalyticsParams) => Loaders;
  now: Date;
};

const json = (status: number, error: string, message: string) => NextResponse.json({ error, message }, { status });

// Hari WIB (UTC+7 tetap) sebagai YYYY-MM-DD.
const day = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
const fileName = (p: AnalyticsParams) => `analitik-${day(Date.parse(p.from))}-${day(Date.parse(p.to) - 1)}.csv`;

const FAILED: Cell[][] = [["Bagian ini gagal dimuat."]];
const entries = (o: object): Cell[][] => Object.entries(o).map(([k, v]) => [k, v as Cell]);
const usage = (x: { name?: string; label?: string; booked_min: number; available_min: number }): Cell[] => [x.name ?? x.label ?? "", x.booked_min, x.available_min];

function build(r: Results): CsvSection[] {
  const S = <K extends keyof Data>(title: string, key: K, f: (d: Data[K]) => Cell[][]): CsvSection => {
    const sec = r[key];
    return { title, rows: sec.ok ? f(sec.data) : FAILED };
  };
  return [
    S("Ringkasan periode ini", "overview", (d) => entries(d.current)), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Ringkasan periode sebelumnya", "overview", (d) => entries(d.previous)), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Pendapatan per ember waktu", "revenue", (d) => [ // i18n-ignore: judul berkas unduhan tetap Indonesia
      ["Mulai", "Online", "DP", "Di tempat", "Pesanan meja", "Periode sebelumnya"],
      ...d.buckets.map((b) => [b.start, b.online, b.deposit, b.on_site, b.orders, b.previous]),
    ]),
    S("Metode bayar dan piutang", "revenue", (d) => [...entries(d.methods), ["owed", d.owed], ["owed_count", d.owed_count], ["dp_held", d.dp_held]]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Alasan batal", "loss", (d) => [["Kategori", "Jumlah"], ...d.cancels.map((c) => [c.category, c.n])]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("No-show per hari dalam minggu", "loss", (d) => [["Hari", "Ditandai", "No-show"], ...d.no_show_by_dow.map((x) => [DAY_LONG[x.dow - 1], x.marked, x.no_show])]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Jam ramai", "timing", (d) => [["Hari", "Jam", "Jumlah"], ...d.heat.map((x) => [DAY_LONG[x.dow - 1], x.hour, x.n])]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Selang pesan ke jadwal", "timing", (d) => [["Selang", "Jumlah"], ...d.lead.map((x) => [x.bucket, x.n])]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Pelanggan baru dan kembali", "timing", (d) => [["Mulai", "Baru", "Kembali"], ...d.customers.map((x) => [x.start, x.new, x.returning])]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Layanan", "resources", (d) => [["Layanan", "Pendapatan", "Terkonfirmasi"], ...d.services.map((x) => [x.name, x.revenue, x.confirmed])]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Keterisian staf", "resources", (d) => [["Staf", "Menit terisi", "Menit tersedia"], ...(d.staff ?? []).map(usage)]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Keterisian lapangan", "resources", (d) => [["Lapangan", "Menit terisi", "Menit tersedia"], ...(d.courts ?? []).map(usage)]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Keterisian meja", "resources", (d) => [["Meja", "Menit terisi", "Menit tersedia"], ...(d.tables ?? []).map(usage)]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Pendapatan per kanal", "channels", (d) => [["Kanal", "Pendapatan"], ...d.revenue_by_channel.map((x) => [x.channel, x.revenue])]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Klik tautan", "channels", (d) => [["Tautan", "Klik"], ...d.links.map((x) => [x.label, x.clicks])]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Voucher", "channels", (d) => [ // i18n-ignore: judul berkas unduhan tetap Indonesia
      ["Kode", "Dipakai", "Diskon", "Pendapatan", "Pelanggan baru"],
      ...d.vouchers.map((x) => [x.code, x.used, x.discount, x.revenue, x.new_customers]),
    ]),
    S("Pesanan meja", "orders", (d) => // i18n-ignore: judul berkas unduhan tetap Indonesia
      d ? [...entries({ revenue: d.revenue, count: d.count, tax: d.tax }), ["Item", "Jumlah"], ...d.top_items.map((x) => [x.name, x.qty])] : [],
    ),
    S("Notifikasi", "notifications", (d) => [["Kanal", "Terkirim", "Gagal"], ...d.map((x) => [x.channel, x.sent, x.failed])]), // i18n-ignore: judul berkas unduhan tetap Indonesia
    S("Funnel per kanal", "funnel", (d) => [ // i18n-ignore: judul berkas unduhan tetap Indonesia
      ["Kanal", "Kunjungan", "Booking dibuat", "Dibayar", "Konversi", "Pendapatan"],
      ...d.channels.map((x) => [x.channel, x.views, x.booked, x.paid, x.conversion, x.revenue]),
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
  let tier: string | null;
  try {
    tier = await deps.getTier(user.id);
  } catch {
    return json(500, "ANALYTICS_LOAD_FAILED", "Bagian ini gagal dimuat.");
  }
  if (tier !== "STUDIO") return json(403, "ANALYTICS_TIER_REQUIRED", "Unduh analitik khusus paket Studio.");

  const p = parseAnalyticsParams(sp, deps.now);
  const loaders = deps.loaders(p);
  const keys = Object.keys(loaders) as (keyof Loaders)[];
  // Satu bagian gagal tidak boleh membatalkan unduhan: loader yang melempar dianggap gagal dimuat.
  const settled = await Promise.all(
    keys.map((k) => loaders[k]().catch((): Section<never> => ({ ok: false, code: "ANALYTICS_LOAD_FAILED", message: "Bagian ini gagal dimuat." }))),
  );
  const results = Object.fromEntries(keys.map((k, i) => [k, settled[i]])) as Results;
  if (settled.some((s) => !s.ok && s.code === "ANALYTICS_RANGE_INVALID")) {
    return json(400, "ANALYTICS_RANGE_INVALID", "Rentang analitik tidak valid.");
  }

  let body: string;
  try {
    body = toCsv(build(results));
  } catch (e) {
    console.error("[analitik/csv] susun CSV gagal", e);
    return json(500, "ANALYTICS_LOAD_FAILED", "Bagian ini gagal dimuat.");
  }
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName(p)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export async function GET(req: Request) {
  const supabase = await createClient();
  const res = await handleAnalyticsCsv(Object.fromEntries(new URL(req.url).searchParams), {
    getUser: async () => (await supabase.auth.getUser()).data.user,
    getTier: async (id) => {
      const { data, error } = await supabase.from("merchants").select("subscription_tier").eq("id", id).maybeSingle();
      if (error) {
        console.error("[analitik/csv] cek paket gagal", error);
        throw error;
      }
      return data?.subscription_tier ?? null;
    },
    loaders: (p) => bindLoaders(supabase, p),
    now: new Date(),
  });
  if (res.ok) return res;
  // Badan galat tampil langsung ke merchant: pesannya diterjemahkan dari kode `error`.
  const { error } = (await res.json()) as { error: string };
  return json(res.status, error, errorText(await getTranslations("errors"), error, "ANALYTICS_LOAD_FAILED"));
}
