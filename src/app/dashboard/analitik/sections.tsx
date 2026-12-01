import "server-only";

import { cache } from "react";

import { buildBookingsHref, DEFAULT_PAGE_SIZE } from "@/app/dashboard/bookings/booking-state";
import { CancelBars } from "@/components/analytics/cancel-bars";
import { CardSkeleton } from "@/components/analytics/card-skeleton";
import { ChannelTable } from "@/components/analytics/channel-table";
import { CustomersChart } from "@/components/analytics/customers-chart";
import { FunnelBars } from "@/components/analytics/funnel-bars";
import { Heatmap } from "@/components/analytics/heatmap";
import { KpiCard } from "@/components/analytics/kpi-card";
import { LeadTime } from "@/components/analytics/lead-time";
import { LinkClicks } from "@/components/analytics/link-clicks";
import { NoShowBars } from "@/components/analytics/no-show-bars";
import { NotifCard } from "@/components/analytics/notif-card";
import { OrdersCard } from "@/components/analytics/orders-card";
import { PaymentDonut } from "@/components/analytics/payment-donut";
import { RevenueChart } from "@/components/analytics/revenue-chart";
import { SectionError } from "@/components/analytics/section-error";
import { TopServices } from "@/components/analytics/top-services";
import { Utilization } from "@/components/analytics/utilization";
import { VoucherTable } from "@/components/analytics/voucher-table";
import {
  loadChannels,
  loadFunnel,
  loadLoss,
  loadNotifications,
  loadOrders,
  loadOverview,
  loadResources,
  loadRevenue,
  loadTiming,
} from "@/lib/analytics/load";
import { analyticsHref, type AnalyticsParams } from "@/lib/analytics/params";
import { fewText, kpiRows } from "@/lib/analytics/view";
import { createClient } from "@/lib/supabase/server";

// Satu render = satu objek params, jadi cache() memanggil tiap RPC sekali walau dipakai beberapa bagian.
const client = cache(createClient);
const overview = cache(async (p: AnalyticsParams) => loadOverview(await client(), p));
const revenue = cache(async (p: AnalyticsParams) => loadRevenue(await client(), p));
const loss = cache(async (p: AnalyticsParams) => loadLoss(await client(), p));
const timing = cache(async (p: AnalyticsParams) => loadTiming(await client(), p));
const resources = cache(async (p: AnalyticsParams) => loadResources(await client(), p));
const channels = cache(async (p: AnalyticsParams) => loadChannels(await client(), p));
const orders = cache(async (p: AnalyticsParams) => loadOrders(await client(), p));
const notifications = cache(async (p: AnalyticsParams) => loadNotifications(await client(), p));
const funnel = cache(async (p: AnalyticsParams) => loadFunnel(await client(), p));

type P = { params: AnalyticsParams };

/**
 * Belum tertagih: booking lewat dengan sisa di tempat ada di tab Perlu tindakan (selama 7 hari).
 * Tanpa saringan bayar: kelompok Belum bayar tidak memuat sisa DP. shortcut: tautan tidak
 * persis sama dengan angka kartu, ganti ke saringan "sisa belum ditagih" bila Booking punya.
 */
const OWED_HREF = buildBookingsHref({ tab: "ACTION", q: "", page: 1, size: DEFAULT_PAGE_SIZE });
const OWED_ACTION = "Tagih di Booking";

// Bagian yang tidak kena saringan layanan memberi catatan saat saringan aktif.
const filterOn = (p: AnalyticsParams) => p.serviceId !== null;
// Kunci dari periode dan layanan: state lokal grafik client (seri tersembunyi, batang/kotak terpilih) ikut reset.
const chartKey = (p: AnalyticsParams) => `${p.period}:${p.serviceId ?? ""}`;

function Fail({ id, title, message, params }: P & { id: string; title: string; message: string }) {
  return <SectionError id={id} title={title} message={message} retryHref={analyticsHref({}, params)} />;
}

const KPI_GRID = "grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-3 xl:grid-cols-6";

export function KpiSkeleton() {
  return (
    <div className={KPI_GRID}>
      {Array.from({ length: 6 }, (_, i) => (
        <CardSkeleton key={i} lines={1} />
      ))}
    </div>
  );
}

export async function KpiSection({ params }: P) {
  const o = await overview(params);
  if (!o.ok) return <Fail id="analitik-ringkasan" title="Ringkasan" message={o.message} params={params} />;
  return (
    <section aria-label="Ringkasan" className={KPI_GRID}>
      {kpiRows(o.data, params.compare).map((k) => (
        <KpiCard key={k.id} {...k} {...(k.id === "owed" ? { href: OWED_HREF, action: OWED_ACTION } : {})} />
      ))}
    </section>
  );
}

export async function RevenueSection({ params }: P) {
  const [r, o] = await Promise.all([revenue(params), overview(params)]);
  if (!r.ok) return <Fail id="analitik-uang" title="Uang masuk" message={r.message} params={params} />;
  return (
    <RevenueChart
      key={chartKey(params)}
      buckets={r.data.buckets}
      bucket={params.bucket}
      compare={params.compare}
      note={o.ok ? fewText(o.data.current.created) : null}
    />
  );
}

export async function PaymentSection({ params }: P) {
  const r = await revenue(params);
  if (!r.ok) return <Fail id="analitik-cara-bayar" title="Cara pelanggan membayar" message={r.message} params={params} />;
  return <PaymentDonut revenue={r.data} period={params.period} owedHref={OWED_HREF} />;
}

export async function FunnelSection({ params }: P) {
  const f = await funnel(params);
  if (!f.ok) return <Fail id="analitik-funnel" title="Dari kunjungan sampai bayar" message={f.message} params={params} />;
  return <FunnelBars funnel={f.data} filterOn={filterOn(params)} />;
}

export async function CancelSection({ params }: P) {
  const l = await loss(params);
  if (!l.ok) return <Fail id="analitik-batal" title="Kenapa booking batal" message={l.message} params={params} />;
  return <CancelBars loss={l.data} />;
}

export async function NoShowSection({ params }: P) {
  const l = await loss(params);
  if (!l.ok) return <Fail id="analitik-tidak-datang" title="Tidak datang per hari" message={l.message} params={params} />;
  return <NoShowBars loss={l.data} />;
}

export async function HeatmapSection({ params }: P) {
  const t = await timing(params);
  if (!t.ok) return <Fail id="analitik-jam-ramai" title="Jam ramai" message={t.message} params={params} />;
  return <Heatmap key={chartKey(params)} heat={t.data.heat} hours={t.data.hours} period={params.period} />;
}

export async function ServicesSection({ params }: P) {
  const r = await resources(params);
  if (!r.ok) return <Fail id="analitik-layanan" title="Layanan teratas" message={r.message} params={params} />;
  // Klik layanan yang sedang dipilih = hapus saringan.
  const hrefFor = Object.fromEntries(
    r.data.services.flatMap((s) =>
      s.service_id ? [[s.service_id, analyticsHref({ serviceId: s.service_id === params.serviceId ? null : s.service_id }, params)]] : [],
    ),
  );
  return <TopServices services={r.data.services} selectedId={params.serviceId} hrefFor={hrefFor} />;
}

export async function UtilizationSection({ params }: P) {
  const r = await resources(params);
  if (!r.ok) return <Fail id="analitik-terisi" title="Terisi" message={r.message} params={params} />;
  return <Utilization key={chartKey(params)} resources={r.data} />;
}

export async function CustomersSection({ params }: P) {
  const t = await timing(params);
  if (!t.ok) return <Fail id="analitik-pelanggan" title="Pelanggan baru dan kembali" message={t.message} params={params} />;
  return <CustomersChart customers={t.data.customers} period={params.period} />;
}

export async function LeadSection({ params }: P) {
  const t = await timing(params);
  if (!t.ok) return <Fail id="analitik-jarak-pesan" title="Seberapa jauh hari mereka memesan" message={t.message} params={params} />;
  return <LeadTime lead={t.data.lead} />;
}

export async function ChannelSection({ params }: P) {
  const [f, c] = await Promise.all([funnel(params), channels(params)]);
  if (!f.ok) return <Fail id="analitik-kanal" title="Kanal" message={f.message} params={params} />;
  if (!c.ok) return <Fail id="analitik-kanal" title="Kanal" message={c.message} params={params} />;
  return <ChannelTable channels={f.data.channels} revenueByChannel={c.data.revenue_by_channel} filterOn={filterOn(params)} />;
}

export async function LinksSection({ params }: P) {
  const c = await channels(params);
  if (!c.ok) return <Fail id="analitik-klik-tautan" title="Klik tautan di halaman bio" message={c.message} params={params} />;
  return <LinkClicks links={c.data.links} filterOn={filterOn(params)} />;
}

export async function VoucherSection({ params }: P) {
  const c = await channels(params);
  if (!c.ok) return <Fail id="analitik-voucher" title="Voucher" message={c.message} params={params} />;
  return <VoucherTable vouchers={c.data.vouchers} filterOn={filterOn(params)} />;
}

/** Hanya tampil bila merchant memakai pesan dari meja (RPC mengembalikan null bila tidak). */
export async function OrdersSection({ params }: P) {
  const o = await orders(params);
  if (!o.ok) return <Fail id="analitik-pesan-meja" title="Pesan dari meja" message={o.message} params={params} />;
  return <OrdersCard orders={o.data} filterOn={filterOn(params)} />;
}

// Belum ada halaman log notifikasi, jadi failedHref sengaja tidak diisi.
export async function NotifSection({ params }: P) {
  const n = await notifications(params);
  if (!n.ok) return <Fail id="analitik-pesan-otomatis" title="Pesan otomatis terkirim" message={n.message} params={params} />;
  return <NotifCard notifications={n.data} filterOn={filterOn(params)} />;
}
