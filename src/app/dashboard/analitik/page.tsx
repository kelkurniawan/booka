import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { BarChart3 } from "lucide-react";

import { CopyLinkButton } from "@/app/dashboard/_today/copy-link-button";
import { CardSkeleton } from "@/components/analytics/card-skeleton";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { analyticsHref, parseAnalyticsParams } from "@/lib/analytics/params";
import { requireMerchant } from "@/lib/auth/session";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

import { FilterLine, HeaderControls } from "./controls";
import { PartBoundary } from "./part-boundary";
import {
  CancelSection,
  ChannelSection,
  CustomersSection,
  FunnelSection,
  HeatmapSection,
  KpiSection,
  KpiSkeleton,
  LeadSection,
  LinksSection,
  NoShowSection,
  NotifSection,
  OrdersSection,
  PaymentSection,
  RevenueSection,
  ServicesSection,
  UtilizationSection,
  VoucherSection,
} from "./sections";

export const metadata: Metadata = { title: "Analitik" };

const DESCRIPTION = "Uang yang masuk, uang yang belum masuk, dan di mana pelanggan berhenti.";

type PartProps = { className: string; title: string; retry: string; tall?: boolean; tour?: string; children: ReactNode };

/**
 * Satu kartu dalam baris flex-wrap; kosong (bagian mengembalikan null) = disembunyikan.
 * Batas error per kartu dikunci URL supaya reset saat periode atau saringan berubah.
 */
function Part({ className, title, retry, tall, tour, children }: PartProps) {
  return (
    <div className={cn("grid min-w-0 empty:hidden", className)} data-tour={tour}>
      <PartBoundary key={retry} id={`analitik-gagal-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`} title={title} retryHref={retry}>
        <Suspense fallback={<CardSkeleton tall={tall} />}>{children}</Suspense>
      </PartBoundary>
    </div>
  );
}

const Row = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap gap-3">{children}</div>;
const Group = ({ children }: { children: ReactNode }) => <h2 className="mt-2 text-base font-semibold">{children}</h2>;

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, merchant } = await requireMerchant();

  if (merchant.subscription_tier !== "STUDIO") {
    return (
      <>
        <PageHeader title="Analitik" description="Pendapatan, tingkat bayar, dan layanan terlaris." />
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BarChart3 />
            </EmptyMedia>
            <EmptyTitle>Fitur paket Studio</EmptyTitle>
            <EmptyDescription>
              Lihat pendapatan per minggu, layanan terlaris, hari tersibuk, dan pelanggan yang
              kembali, lengkap per staf.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link href={ROUTES.billing}>Lihat paket Studio</Link>
            </Button>
          </EmptyContent>
        </Empty>
      </>
    );
  }

  const params = parseAnalyticsParams(await searchParams, new Date());
  const supabase = await createClient();
  const retry = analyticsHref({}, params);
  const [firstBooking, firstOrder, service] = await Promise.all([
    // Usaha baru = belum pernah ada booking maupun pesanan meja (bukan hanya di periode ini).
    supabase.from("bookings").select("id").eq("merchant_id", user.id).limit(1),
    supabase.from("orders").select("id").eq("merchant_id", user.id).limit(1),
    params.serviceId
      ? supabase.from("services").select("name").eq("id", params.serviceId).eq("merchant_id", user.id).maybeSingle()
      : null,
  ]);
  for (const [what, r] of [["booking", firstBooking], ["pesanan meja", firstOrder]] as const) {
    if (r.error) console.error(`[analitik] gagal memeriksa ${what} pertama`, { userId: user.id, error: r.error });
  }
  if (service?.error) console.error("[analitik] gagal memuat nama layanan", { userId: user.id, error: service.error });
  // Gagal memeriksa = anggap bukan usaha baru; bagian-bagian di bawah menangani gagalnya sendiri.
  const isNew = !firstBooking.error && !firstOrder.error && firstBooking.data.length === 0 && firstOrder.data.length === 0;
  const serviceName = params.serviceId ? (service?.data?.name ?? "tidak ditemukan") : null;

  const header = (
    <>
      <PageHeader title="Analitik" description={DESCRIPTION} action={<HeaderControls params={params} />} />
      <FilterLine params={params} serviceName={serviceName} />
    </>
  );

  if (isNew) {
    return (
      <>
        {header}
        <section aria-labelledby="analitik-baru" className="bg-card flex flex-wrap items-center gap-5 rounded-xl border p-5">
          <svg viewBox="0 0 120 72" aria-hidden="true" className="h-24 w-40 flex-none">
            <rect x="8" y="40" width="14" height="24" rx="3" className="fill-chart-5" />
            <rect x="30" y="28" width="14" height="36" rx="3" className="fill-chart-2" />
            <rect x="52" y="18" width="14" height="46" rx="3" className="fill-chart-1" />
            <rect x="74" y="34" width="14" height="30" rx="3" className="fill-chart-3" />
            <rect x="96" y="10" width="14" height="54" rx="3" className="fill-chart-4" />
          </svg>
          <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-1.5">
            <h2 id="analitik-baru" className="text-lg font-semibold">Grafik muncul setelah booking pertama</h2>
            <p className="text-muted-foreground">
              Setiap booking, pembayaran, dan kunjungan ke halaman Anda tercatat di sini. Bagikan tautan halaman
              booking supaya pelanggan mulai memesan.
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              <CopyLinkButton path={ROUTES.merchantPage(merchant.username)} label="Salin tautan halaman" />
              <Button asChild variant="outline" className="h-11">
                <Link href={ROUTES.newBooking}>Buat booking manual</Link>
              </Button>
            </div>
          </div>
        </section>
        <Row>
          <Part className="flex-[1_1_300px]" title="Cara pelanggan membayar" retry={retry}><PaymentSection params={params} /></Part>
          <Part className="flex-[1_1_300px]" title="Dari kunjungan sampai bayar" retry={retry}><FunnelSection params={params} /></Part>
          <Part className="flex-[1_1_300px]" title="Tidak datang per hari" retry={retry}><NoShowSection params={params} /></Part>
        </Row>
      </>
    );
  }

  return (
    <>
      {header}

      <div data-tour="analytics-summary">
        <PartBoundary key={retry} id="analitik-gagal-ringkasan" title="Ringkasan" retryHref={retry}>
          <Suspense fallback={<KpiSkeleton />}>
            <KpiSection params={params} />
          </Suspense>
        </PartBoundary>
      </div>

      <h2 className="sr-only">Uang masuk dan cara bayar</h2>
      <Row>
        <Part className="flex-[2_1_560px]" tall tour="analytics-revenue" title="Uang masuk" retry={retry}><RevenueSection params={params} /></Part>
        <Part className="flex-[1_1_300px]" tall title="Cara pelanggan membayar" retry={retry}><PaymentSection params={params} /></Part>
      </Row>

      <Group>Di mana pelanggan berhenti</Group>
      <Row>
        <Part className="flex-[2_1_460px]" title="Dari kunjungan sampai bayar" retry={retry}><FunnelSection params={params} /></Part>
        <Part className="flex-[1_1_280px]" title="Kenapa booking batal" retry={retry}><CancelSection params={params} /></Part>
        <Part className="flex-[1_1_260px]" title="Tidak datang per hari" retry={retry}><NoShowSection params={params} /></Part>
      </Row>

      <Group>Kapan dan apa yang laku</Group>
      <Row>
        <Part className="flex-[2_1_520px]" tall title="Jam ramai" retry={retry}><HeatmapSection params={params} /></Part>
        <Part className="flex-[1_1_380px]" tour="analytics-services" title="Layanan teratas" retry={retry}><ServicesSection params={params} /></Part>
      </Row>
      <Row>
        <Part className="flex-[1_1_340px]" title="Terisi" retry={retry}><UtilizationSection params={params} /></Part>
        <Part className="flex-[1_1_340px]" title="Pelanggan baru dan kembali" retry={retry}><CustomersSection params={params} /></Part>
        <Part className="flex-[1_1_280px]" title="Seberapa jauh hari mereka memesan" retry={retry}><LeadSection params={params} /></Part>
      </Row>

      <Group>Dari mana pelanggan datang</Group>
      <Row>
        <Part className="flex-[2_1_520px]" title="Kanal" retry={retry}><ChannelSection params={params} /></Part>
        <Part className="flex-[1_1_260px]" title="Klik tautan di halaman bio" retry={retry}><LinksSection params={params} /></Part>
      </Row>
      <Row>
        <Part className="flex-[1_1_300px]" title="Voucher" retry={retry}><VoucherSection params={params} /></Part>
        <Part className="flex-[1_1_300px]" title="Pesan dari meja" retry={retry}><OrdersSection params={params} /></Part>
        <Part className="flex-[1_1_260px]" title="Pesan otomatis terkirim" retry={retry}><NotifSection params={params} /></Part>
      </Row>

      <p className="text-muted-foreground text-xs">
        Uang masuk menghitung pembayaran yang sudah lunas: QRIS online, DP, dan bayar di tempat yang sudah ditandai.
        Kunjungan dihitung per sesi browser tanpa cookie pelacak.
      </p>
    </>
  );
}
