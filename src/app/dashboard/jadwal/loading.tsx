import { useTranslations } from "next-intl";

import { Skeleton } from "@/components/ui/skeleton";

/** Keadaan "memuat" papan J1. */
export default function ScheduleLoading() {
  const t = useTranslations("schedule");
  return (
    <>
      <p role="status" className="text-muted-foreground py-10 text-center text-sm">
        {t("loading")}
      </p>
      <div aria-hidden="true" className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-96 w-full" />
      </div>
    </>
  );
}
