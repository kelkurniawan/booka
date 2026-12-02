import "server-only";

import { cache } from "react";
import { getLocale, getTranslations } from "next-intl/server";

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
import type { Ax, Tx } from "@/lib/analytics/ax";
import { analyticsHref, type AnalyticsParams } from "@/lib/analytics/params";
import type { Locale } from "@/i18n/locales";
import { fewText, kpiRows } from "@/lib/analytics/view";
import { createClient } from "@/lib/supabase/server";

import { owedLink } from "./links";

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

/** Penerjemah analitik bahasa merchant untuk bagian server (namespace `analytics`). */
async function getAx(): Promise<Ax> {
  const [t, locale] = await Promise.all([getTranslations("analytics"), getLocale()]);
  return { t: t as unknown as Tx, locale: locale as Locale };
}

const owedAction = (p: AnalyticsParams, count: number, ax: Ax) => {
  const l = owedLink(p, count, ax);
  return { href: l.href, action: l.label };
};

// Bagian yang tidak kena saringan layanan memberi catatan saat saringan aktif.
const filterOn = (p: AnalyticsParams) => p.serviceId !== null;
// Kunci dari periode dan layanan: state lokal grafik client (seri tersembunyi, batang/kotak terpilih) ikut reset.
const chartKey = (p: AnalyticsParams) => `${p.period}:${p.serviceId ?? ""}`;

/** `section` = kunci `analytics.titles.*`; pesan dari kode galat bagian (`analytics.errors.*`), bukan teks mentah loader. */
async function Fail({ id, section, code, params }: P & { id: string; section: string; code: string }) {
  const t = await getTranslations("analytics");
  return (
    <SectionError id={id} title={t(`titles.${section}` as never)} message={t(`errors.${code}` as never)} retryHref={analyticsHref({}, params)} />
  );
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
  const [o, ax] = await Promise.all([overview(params), getAx()]);
  if (!o.ok) return <Fail id="analitik-ringkasan" section="summary" code={o.code} params={params} />;
  return (
    <section aria-label={ax.t("titles.summary")} className={KPI_GRID}>
      {kpiRows(o.data, params.compare, ax).map((k) => (
        <KpiCard key={k.id} {...k} {...(k.id === "owed" ? owedAction(params, o.data.current.owed_count, ax) : {})} />
      ))}
    </section>
  );
}

export async function RevenueSection({ params }: P) {
  const [r, o, ax] = await Promise.all([revenue(params), overview(params), getAx()]);
  if (!r.ok) return <Fail id="analitik-uang" section="revenue" code={r.code} params={params} />;
  return (
    <RevenueChart
      key={chartKey(params)}
      buckets={r.data.buckets}
      bucket={params.bucket}
      compare={params.compare}
      note={o.ok ? fewText(o.data.current.created, ax) : null}
    />
  );
}

export async function PaymentSection({ params }: P) {
  const [r, ax] = await Promise.all([revenue(params), getAx()]);
  if (!r.ok) return <Fail id="analitik-cara-bayar" section="payment" code={r.code} params={params} />;
  return <PaymentDonut revenue={r.data} period={params.period} owed={owedLink(params, r.data.owed_count, ax)} />;
}

export async function FunnelSection({ params }: P) {
  const f = await funnel(params);
  if (!f.ok) return <Fail id="analitik-funnel" section="funnel" code={f.code} params={params} />;
  return <FunnelBars funnel={f.data} filterOn={filterOn(params)} />;
}

export async function CancelSection({ params }: P) {
  const l = await loss(params);
  if (!l.ok) return <Fail id="analitik-batal" section="cancel" code={l.code} params={params} />;
  return <CancelBars loss={l.data} />;
}

export async function NoShowSection({ params }: P) {
  const l = await loss(params);
  if (!l.ok) return <Fail id="analitik-tidak-datang" section="noShow" code={l.code} params={params} />;
  return <NoShowBars loss={l.data} />;
}

export async function HeatmapSection({ params }: P) {
  const t = await timing(params);
  if (!t.ok) return <Fail id="analitik-jam-ramai" section="heatmap" code={t.code} params={params} />;
  return <Heatmap key={chartKey(params)} heat={t.data.heat} hours={t.data.hours} period={params.period} />;
}

export async function ServicesSection({ params }: P) {
  const r = await resources(params);
  if (!r.ok) return <Fail id="analitik-layanan" section="services" code={r.code} params={params} />;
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
  if (!r.ok) return <Fail id="analitik-terisi" section="utilization" code={r.code} params={params} />;
  return <Utilization key={chartKey(params)} resources={r.data} />;
}

export async function CustomersSection({ params }: P) {
  const t = await timing(params);
  if (!t.ok) return <Fail id="analitik-pelanggan" section="customers" code={t.code} params={params} />;
  return <CustomersChart customers={t.data.customers} period={params.period} />;
}

export async function LeadSection({ params }: P) {
  const t = await timing(params);
  if (!t.ok) return <Fail id="analitik-jarak-pesan" section="lead" code={t.code} params={params} />;
  return <LeadTime lead={t.data.lead} />;
}

export async function ChannelSection({ params }: P) {
  const [f, c] = await Promise.all([funnel(params), channels(params)]);
  if (!f.ok) return <Fail id="analitik-kanal" section="channel" code={f.code} params={params} />;
  if (!c.ok) return <Fail id="analitik-kanal" section="channel" code={c.code} params={params} />;
  return <ChannelTable channels={f.data.channels} revenueByChannel={c.data.revenue_by_channel} filterOn={filterOn(params)} />;
}

export async function LinksSection({ params }: P) {
  const c = await channels(params);
  if (!c.ok) return <Fail id="analitik-klik-tautan" section="links" code={c.code} params={params} />;
  return <LinkClicks links={c.data.links} filterOn={filterOn(params)} />;
}

export async function VoucherSection({ params }: P) {
  const c = await channels(params);
  if (!c.ok) return <Fail id="analitik-voucher" section="voucher" code={c.code} params={params} />;
  return <VoucherTable vouchers={c.data.vouchers} filterOn={filterOn(params)} />;
}

/** Hanya tampil bila merchant memakai pesan dari meja (RPC mengembalikan null bila tidak). */
export async function OrdersSection({ params }: P) {
  const o = await orders(params);
  if (!o.ok) return <Fail id="analitik-pesan-meja" section="orders" code={o.code} params={params} />;
  return <OrdersCard orders={o.data} filterOn={filterOn(params)} />;
}

// Belum ada halaman log notifikasi, jadi failedHref sengaja tidak diisi.
export async function NotifSection({ params }: P) {
  const n = await notifications(params);
  if (!n.ok) return <Fail id="analitik-pesan-otomatis" section="notif" code={n.code} params={params} />;
  return <NotifCard notifications={n.data} filterOn={filterOn(params)} />;
}
