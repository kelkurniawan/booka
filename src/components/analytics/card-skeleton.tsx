import { useTranslations } from "next-intl";

import { Skeleton } from "@/components/ui/skeleton";

/** Kerangka satu kartu saat bagiannya masih dimuat (fallback Suspense). */
export function CardSkeleton({ lines = 2, tall = false }: { lines?: number; tall?: boolean }) {
  const t = useTranslations("analytics.card");
  return (
    <div aria-busy="true" className="bg-card flex min-w-0 flex-col gap-3 rounded-xl border p-4">
      <span className="sr-only">{t("loading")}</span>
      <Skeleton className="h-4 w-1/3" />
      {tall ? <Skeleton className="h-44 w-full" /> : null}
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className="h-3 w-full" />
      ))}
    </div>
  );
}
