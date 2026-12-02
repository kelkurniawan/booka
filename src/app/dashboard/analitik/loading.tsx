import { useTranslations } from "next-intl";

import { CardSkeleton } from "@/components/analytics/card-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

import { KpiSkeleton } from "./sections";

/** Papan Kosong, keadaan Memuat: enam kartu ringkasan, grafik uang masuk, dan donut. */
export default function AnalyticsLoading() {
  const t = useTranslations("analytics.page");
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <div aria-hidden="true" className="space-y-1">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <KpiSkeleton />
      <div className="flex flex-wrap gap-3">
        <div className="grid min-w-0 flex-[2_1_560px]">
          <CardSkeleton tall />
        </div>
        <div className="grid min-w-0 flex-[1_1_300px]">
          <CardSkeleton tall />
        </div>
      </div>
      <p className="text-muted-foreground text-sm">{t("loading")}</p>
    </div>
  );
}
