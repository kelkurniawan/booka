"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";

/** Papan Kosong, keadaan Gagal: seluruh halaman gagal (bagian yang gagal sendiri punya PartBoundary). */
export default function AnalyticsError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const t = useTranslations("analytics.page");
  const tc = useTranslations("common");
  useEffect(() => {
    console.error("[analitik] halaman gagal dimuat", error);
  }, [error]);
  return (
    <div role="alert" className="bg-card flex flex-wrap items-center gap-3 rounded-xl border p-4">
      <p className="flex-[1_1_300px] text-sm">{t("failed")}</p>
      <Button className="h-11" onClick={() => retry()}>
        {tc("actions.retry")}
      </Button>
    </div>
  );
}
