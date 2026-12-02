"use client";

import { useEffect, useState } from "react";
import {
  Bar as RBar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  useActiveTooltipDataPoints,
  XAxis,
  YAxis,
} from "recharts";

import { useMedia } from "@/components/booking-page/use-motion-allowed";
import { rpFull, rpShort } from "@/lib/analytics/format";
import type { Bucket } from "@/lib/analytics/params";
import type { Revenue } from "@/lib/analytics/types";
import { bucketLabel, bucketUnit, type Color } from "@/lib/analytics/view";
import { cn } from "@/lib/utils";

import { FOCUS, Swatch } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

type Key = "online" | "deposit" | "on_site" | "orders";
// Urutan seri tetap di semua grafik: warna sama berarti hal sama. `labelKey` = kunci katalog `analytics.revenue.*`.
const SERIES: { key: Key; labelKey: string; color: Color }[] = [
  { key: "online", labelKey: "online", color: 1 },
  // Termasuk DP booking permintaan (REQUEST) yang dibayar online.
  { key: "deposit", labelKey: "deposit", color: 2 },
  { key: "on_site", labelKey: "onSite", color: 4 },
  { key: "orders", labelKey: "orders", color: 6 },
];

/**
 * Melaporkan ember yang sedang aktif di tooltip (tetikus atau panah keyboard lewat
 * accessibilityLayer) ke induk, supaya baris detail aria-live ikut berubah.
 */
function ActiveBucket({ onChange }: { onChange: (start: string | null) => void }) {
  const start = useActiveTooltipDataPoints<{ start: string }>()?.[0]?.start ?? null;
  useEffect(() => onChange(start), [start, onChange]);
  return null;
}

/** Uang masuk per ember, kolom bertumpuk menurut cara bayar, garis putus-putus periode sebelumnya. */
export function RevenueChart({
  buckets,
  bucket,
  compare,
  note,
}: {
  buckets: Revenue["buckets"];
  bucket: Bucket;
  compare: boolean;
  /** Kalimat tambahan di bawah grafik, misalnya teks data sedikit. */
  note?: string | null;
}) {
  const [hidden, setHidden] = useState<Partial<Record<Key, boolean>>>({});
  const [picked, setPicked] = useState<number | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const ax = useAx();
  const { t } = ax;
  const money = (n: number) => rpShort(n, ax);

  const series = SERIES.filter((s) => s.key !== "orders" || buckets.some((b) => b.orders > 0)).map((s) => ({
    ...s,
    label: t(`revenue.${s.labelKey}`),
  }));
  const visible = series.filter((s) => !hidden[s.key]);
  const data = buckets.map((b) => ({ ...b, ...bucketLabel(b.start, bucket, ax) }));
  const sum = (b: Revenue["buckets"][number]) => series.reduce((a, s) => a + b[s.key], 0);
  const total = buckets.reduce((a, b) => a + sum(b), 0);
  const totalOf = (k: Key) => buckets.reduce((a, b) => a + b[k], 0);
  const u = bucketUnit(bucket, ax);
  const name = u.name;
  const empty = total === 0 && !(compare && buckets.some((b) => b.previous > 0));
  // Ember aktif (tetikus atau keyboard) didahulukan, lalu batang yang diklik.
  const p = data.find((b) => b.start === active) ?? (picked !== null ? data[picked] : undefined);
  const pickedText = p
    ? compare
      ? t("revenue.pickedCompare", { label: p.full, total: money(sum(p)), previous: money(p.previous) })
      : t("revenue.picked", { label: p.full, total: money(sum(p)) })
    : t("revenue.pickedHint");
  const notes = [bucket === "month" ? t("revenue.partialMonths") : null, note].filter(Boolean).join(" ");

  return (
    <SectionCard
      id="analitik-uang"
      title={t("titles.revenue")}
      sub={t("revenue.sub", { unit: name })}
      aside={<strong className="text-sm tabular-nums md:hidden">{money(total)}</strong>}
      empty={empty ? t("revenue.empty") : undefined}
      note={notes || undefined}
    >
      <div className="flex flex-wrap gap-1">
        {series.map((s) => {
          const on = !hidden[s.key];
          return (
            <button
              key={s.key}
              type="button"
              aria-pressed={on}
              onClick={() => setHidden((h) => ({ ...h, [s.key]: on }))}
              className={cn(
                "hover:bg-muted inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs pointer-coarse:min-h-11",
                FOCUS,
                !on && "text-muted-foreground line-through",
              )}
            >
              <Swatch color={s.color} className={on ? undefined : "opacity-25"} />
              {s.label} <strong className="tabular-nums">{money(totalOf(s.key))}</strong>
            </button>
          );
        })}
      </div>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            role="img"
            aria-label={t("revenue.aria", { unit: name, total: money(total) })}
            margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
          >
            <ActiveBucket onChange={setActive} />
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="tick" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} minTickGap={8} />
            <YAxis tickFormatter={money} tickLine={false} axisLine={false} width={64} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              isAnimationActive={false}
              content={({ active, label, payload }) => {
                const row = payload?.[0]?.payload as (typeof data)[number] | undefined;
                if (!active || !row) return null;
                return (
                  <div className="bg-popover text-popover-foreground rounded-md border px-2.5 py-1.5 text-xs shadow-sm">
                    <p className="font-medium">{row.full ?? label}</p>
                    {visible.map((s) => (
                      <p key={s.key} className="flex items-center gap-1.5 tabular-nums">
                        <Swatch color={s.color} />
                        {s.label}: {rpFull(row[s.key])}
                      </p>
                    ))}
                    {compare ? <p className="text-muted-foreground tabular-nums">{t("revenue.tooltipPrevious", { amount: rpFull(row.previous) })}</p> : null}
                  </div>
                );
              }}
            />
            {visible.map((s, i) => (
              <RBar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stackId="uang"
                fill={`var(--chart-${s.color})`}
                radius={i === visible.length - 1 ? [3, 3, 0, 0] : 0}
                isAnimationActive={!reduced}
                maxBarSize={40}
                onClick={(_, i) => setPicked((cur) => (cur === i ? null : i))}
              />
            ))}
            {compare ? (
              <Line
                dataKey="previous"
                name={t("revenue.previousPeriod")}
                stroke="var(--muted-foreground)"
                strokeWidth={1.5}
                strokeDasharray="5 4"
                dot={false}
                activeDot={false}
                isAnimationActive={!reduced}
              />
            ) : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span aria-live="polite" className="tabular-nums">{pickedText}</span>
        {compare ? (
          <span className="text-muted-foreground inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="border-muted-foreground inline-block w-5 border-t-2 border-dashed" />
            {t("revenue.previousPeriod")}
          </span>
        ) : null}
      </div>
      <DataTable
        caption={t("revenue.caption", { unit: name })}
        head={[u.head, ...series.map((s) => s.label), t("revenue.total"), ...(compare ? [t("revenue.previous")] : [])]}
        rows={data.map((b) => [b.full, ...series.map((s) => rpFull(b[s.key])), rpFull(sum(b)), ...(compare ? [rpFull(b.previous)] : [])])}
      />
    </SectionCard>
  );
}
