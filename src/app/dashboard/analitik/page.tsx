import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { BarChart3 } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { useTranslations } from "next-intl";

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

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("analytics.page"))("title") };
}

// Id aman untuk anchor error per bagian (tetap sama di semua bahasa, tidak diturunkan dari judul terjemahan).
const PART_SLUG = {
  payment: "cara-pelanggan-membayar",
  funnel: "dari-kunjungan-sampai-bayar",
  noShow: "tidak-datang-per-hari",
  revenue: "uang-masuk",
  cancel: "kenapa-booking-batal",
  heatmap: "jam-ramai",
  services: "layanan-teratas",
  utilization: "terisi",
  customers: "pelanggan-baru-dan-kembali",
  lead: "seberapa-jauh-hari-mereka-memesan",
  channel: "kanal",
  links: "klik-tautan-di-halaman-bio",
  voucher: "voucher",
  orders: "pesan-dari-meja",
  notif: "pesan-otomatis-terkirim",
} as const;

type PartProps = { className: string; name: keyof typeof PART_SLUG; retry: string; tall?: boolean; tour?: string; children: ReactNode };

/**
 * Satu kartu dalam baris flex-wrap; kosong (bagian mengembalikan null) = disembunyikan.
 * Batas error per kartu dikunci URL supaya reset saat periode atau saringan berubah.
 */
function Part({ className, name, retry, tall, tour, children }: PartProps) {
  const t = useTranslations("analytics.titles");
  const title = t(name);
  return (
    <div className={cn("grid min-w-0 empty:hidden", className)} data-tour={tour}>
      <PartBoundary key={retry} id={`analitik-gagal-${PART_SLUG[name]}`} title={title} retryHref={retry}>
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
  const [{ user, merchant }, t] = await Promise.all([requireMerchant(), getTranslations("analytics")]);

  if (merchant.subscription_tier !== "STUDIO") {
    return (
      <>
        <PageHeader title={t("page.title")} description={t("page.lockedDescription")} />
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BarChart3 />
            </EmptyMedia>
            <EmptyTitle>{t("page.studioTitle")}</EmptyTitle>
            <EmptyDescription>{t("page.studioBody")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link href={ROUTES.billing}>{t("page.viewStudio")}</Link>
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
  const serviceName = params.serviceId ? (service?.data?.name ?? t("page.serviceNotFound")) : null;

  const header = (
    <>
      <PageHeader title={t("page.title")} description={t("page.description")} action={<HeaderControls params={params} />} />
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
            <h2 id="analitik-baru" className="text-lg font-semibold">{t("page.newTitle")}</h2>
            <p className="text-muted-foreground">{t("page.newBody")}</p>
            <div className="mt-1 flex flex-wrap gap-2">
              <CopyLinkButton path={ROUTES.merchantPage(merchant.username)} label={t("page.copyLink")} />
              <Button asChild variant="outline" className="h-11">
                <Link href={ROUTES.newBooking}>{t("page.manualBooking")}</Link>
              </Button>
            </div>
          </div>
        </section>
        <Row>
          <Part className="flex-[1_1_300px]" name="payment" retry={retry}><PaymentSection params={params} /></Part>
          <Part className="flex-[1_1_300px]" name="funnel" retry={retry}><FunnelSection params={params} /></Part>
          <Part className="flex-[1_1_300px]" name="noShow" retry={retry}><NoShowSection params={params} /></Part>
        </Row>
      </>
    );
  }

  return (
    <>
      {header}

      <div data-tour="analytics-summary">
        <PartBoundary key={retry} id="analitik-gagal-ringkasan" title={t("titles.summary")} retryHref={retry}>
          <Suspense fallback={<KpiSkeleton />}>
            <KpiSection params={params} />
          </Suspense>
        </PartBoundary>
      </div>

      <h2 className="sr-only">{t("page.groupMoney")}</h2>
      <Row>
        <Part className="flex-[2_1_560px]" tall tour="analytics-revenue" name="revenue" retry={retry}><RevenueSection params={params} /></Part>
        <Part className="flex-[1_1_300px]" tall name="payment" retry={retry}><PaymentSection params={params} /></Part>
      </Row>

      <Group>{t("page.groupDrop")}</Group>
      <Row>
        <Part className="flex-[2_1_460px]" name="funnel" retry={retry}><FunnelSection params={params} /></Part>
        <Part className="flex-[1_1_280px]" name="cancel" retry={retry}><CancelSection params={params} /></Part>
        <Part className="flex-[1_1_260px]" name="noShow" retry={retry}><NoShowSection params={params} /></Part>
      </Row>

      <Group>{t("page.groupWhen")}</Group>
      <Row>
        <Part className="flex-[2_1_520px]" tall name="heatmap" retry={retry}><HeatmapSection params={params} /></Part>
        <Part className="flex-[1_1_380px]" tour="analytics-services" name="services" retry={retry}><ServicesSection params={params} /></Part>
      </Row>
      <Row>
        <Part className="flex-[1_1_340px]" name="utilization" retry={retry}><UtilizationSection params={params} /></Part>
        <Part className="flex-[1_1_340px]" name="customers" retry={retry}><CustomersSection params={params} /></Part>
        <Part className="flex-[1_1_280px]" name="lead" retry={retry}><LeadSection params={params} /></Part>
      </Row>

      <Group>{t("page.groupSource")}</Group>
      <Row>
        <Part className="flex-[2_1_520px]" name="channel" retry={retry}><ChannelSection params={params} /></Part>
        <Part className="flex-[1_1_260px]" name="links" retry={retry}><LinksSection params={params} /></Part>
      </Row>
      <Row>
        <Part className="flex-[1_1_300px]" name="voucher" retry={retry}><VoucherSection params={params} /></Part>
        <Part className="flex-[1_1_300px]" name="orders" retry={retry}><OrdersSection params={params} /></Part>
        <Part className="flex-[1_1_260px]" name="notif" retry={retry}><NotifSection params={params} /></Part>
      </Row>

      <p className="text-muted-foreground text-xs">{t("page.footnote")}</p>
    </>
  );
}
