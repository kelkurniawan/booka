import Link from "next/link";

import { FOCUS } from "@/components/analytics/bar";
import { useAx } from "@/components/analytics/use-ax";
import type { AnalyticsParams } from "@/lib/analytics/params";
import { cn } from "@/lib/utils";

import { controlLinks, rangeText } from "./links";

const BOX = "inline-flex min-h-9 items-center rounded-md px-3 text-sm whitespace-nowrap pointer-coarse:min-h-11";

/** Isi kanan header: periode, banding, dan Unduh CSV (dua terakhir hanya di layar lebar, sesuai papan Hp). */
export function HeaderControls({ params }: { params: AnalyticsParams }) {
  const ax = useAx();
  const { t } = ax;
  const l = controlLinks(params, ax);
  return (
    <div className="flex flex-wrap items-center gap-2" data-tour="analytics-controls">
      <nav aria-label={t("controls.rangeLabel")} className="bg-muted flex gap-0.5 overflow-x-auto rounded-lg p-0.5">
        {l.periods.map((x) => (
          <Link
            key={x.href}
            href={x.href}
            aria-current={x.on ? "page" : undefined}
            className={cn(BOX, FOCUS, x.on ? "bg-background font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            {x.label}
          </Link>
        ))}
      </nav>
      <Link href={l.compare} className={cn(BOX, FOCUS, "hover:bg-muted hidden gap-2 border md:inline-flex")}>
        <span
          aria-hidden="true"
          className={cn("size-3.5 rounded-[4px] border", params.compare && "bg-foreground border-foreground")}
        />
        {t("controls.compare")}
        <span className="sr-only">{params.compare ? t("controls.compareOn") : t("controls.compareOff")}</span>
      </Link>
      <a href={l.csv} className={cn(BOX, FOCUS, "bg-background hover:bg-muted hidden border md:inline-flex")}>
        {t("controls.csv")}
      </a>
    </div>
  );
}

/** Baris di bawah header: rentang tanggal dan chip saringan layanan. */
export function FilterLine({ params, serviceName }: { params: AnalyticsParams; serviceName: string | null }) {
  const ax = useAx();
  const { t } = ax;
  const l = controlLinks(params, ax);
  return (
    <div className="text-muted-foreground flex min-h-8 flex-wrap items-center gap-2 text-sm">
      <span>
        {rangeText(params, ax)}
        {params.compare ? t("controls.vsPrevious") : ""}
      </span>
      {params.serviceId ? (
        <Link
          href={l.clearService}
          aria-label={t("controls.clearService", { name: serviceName ?? "" })}
          className={cn(BOX, FOCUS, "bg-chart-1/10 text-foreground border-chart-1 hover:bg-chart-1/20 gap-1.5 rounded-full border")}
        >
          <span aria-hidden="true" className="bg-chart-1 size-2.5 rounded-full" />
          {t("controls.servicePrefix", { name: serviceName ?? "" })}
          <span aria-hidden="true" className="text-muted-foreground text-base leading-none">
            ×
          </span>
        </Link>
      ) : (
        <span className="hidden md:inline">{t("controls.filterHint")}</span>
      )}
    </div>
  );
}
