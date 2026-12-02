import type { Trend } from "@/lib/analytics/format";
import type { Color } from "@/lib/analytics/view";
import { cn } from "@/lib/utils";

import { FG, FOCUS, Swatch } from "./bar";
import { useAx } from "./use-ax";

const TONE: Record<Trend["tone"], string> = {
  good: "text-trend-good",
  bad: "text-trend-bad",
  flat: "text-muted-foreground",
};

function sparkPath(values: number[]) {
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(1)} ${(23 - ((v - min) / span) * 20).toFixed(1)}`);
  return { line: `M${pts.join(" L")}`, area: `M0 26 L${pts.join(" L")} L100 26 Z` };
}

/** Kartu ringkasan. Warna hanya di titik dan sparkline; angka dan teks warna biasa. */
export function KpiCard({
  label,
  short,
  value,
  note,
  trend,
  spark,
  color,
  href,
  action,
}: {
  label: string;
  short?: string;
  value: string;
  note: string;
  trend: Trend | null;
  spark: number[];
  color: Color;
  href?: string;
  /** Teks tautan yang tampil bila `href` ada, misalnya "Lihat 3 booking sisa belum ditagih". */
  action?: string;
}) {
  const { t } = useAx();
  const notEnough = t("format.notEnough");
  const s = spark.length > 1 ? sparkPath(spark) : null;
  const body = (
    <>
      <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <Swatch color={color} />
        <span className="hidden md:inline">{label}</span>
        <span className="md:hidden">{short ?? label}</span>
      </span>
      <strong className="text-xl font-semibold tabular-nums md:text-2xl">{value}</strong>
      {s ? (
        <svg viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true" className={cn("hidden h-6 w-full md:block", FG[color])}>
          <path d={s.area} fill="currentColor" opacity={0.12} />
          <path d={s.line} fill="none" stroke="currentColor" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
        </svg>
      ) : null}
      {/* Nilai sudah berupa teks "data belum cukup": jangan ulangi teks yang sama di baris perubahan. */}
      {trend && trend.text !== value ? (
        <span className={cn("text-xs font-medium", TONE[trend.tone])}>
          {trend.arrow ? <span aria-hidden="true">{trend.arrow} </span> : null}
          {trend.text}
        </span>
      ) : null}
      {/* Di HP catatan disembunyikan, kecuali nilainya "Data belum cukup": angka mentah tetap tampil. */}
      <span className={cn("text-muted-foreground text-xs md:block", value !== notEnough && "hidden")}>{note}</span>
      {href && action ? <span className="text-xs font-medium underline underline-offset-4">{action}</span> : null}
    </>
  );
  const cls = "bg-card text-card-foreground flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 md:p-4";
  return href ? (
    <a href={href} className={cn(cls, "hover:bg-muted/50", FOCUS)}>{body}</a>
  ) : (
    <article className={cls}>{body}</article>
  );
}
