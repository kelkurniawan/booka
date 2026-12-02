"use client";

import { useState } from "react";

import type { Period } from "@/lib/analytics/params";
import type { Timing } from "@/lib/analytics/types";
import { dayLong, heatGrid, partLabels, periodPhrase } from "@/lib/analytics/view";
import { cn } from "@/lib/utils";

import { FOCUS } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

// Skala panas Sunkist: terang menggelap ke ramai, dan sebaliknya di mode gelap (redup ke terang).
const HEAT = [
  "bg-chart-5/40",
  "bg-chart-5",
  "bg-chart-2 dark:bg-chart-4",
  "bg-chart-1",
  "bg-chart-4 dark:bg-chart-2",
];

export function Heatmap({ heat, hours, period }: { heat: Timing["heat"]; hours: Timing["hours"]; period: Period }) {
  const ax = useAx();
  const { t } = ax;
  const g = heatGrid({ heat, hours }, ax);
  const [cell, setCell] = useState<{ dow: number; hour: number } | null>(null);
  const picked = cell && g.days[cell.dow - 1].cells.find((c) => c.hour === cell.hour);
  const text = picked ? t("heatmap.picked", { label: picked.label, count: picked.n, period: periodPhrase(period, ax) }) : g.peakText;
  const cols = { gridTemplateColumns: `2.25rem repeat(${g.hours.length}, minmax(0, 1fr))` };

  return (
    <SectionCard
      id="analitik-jam-ramai"
      title={t("titles.heatmap")}
      sub={
        <>
          <span className="hidden md:inline">{t("heatmap.subDesktop")}</span>
          <span className="md:hidden">{t("heatmap.subMobile")}</span>
        </>
      }
      aside={
        <span className="text-muted-foreground inline-flex items-center gap-1 text-[11px]">
          {t("heatmap.quiet")}
          {HEAT.map((c) => (
            <span key={c} aria-hidden="true" className={cn("inline-block h-2.5 w-3.5 rounded-[3px]", c)} />
          ))}
          {t("heatmap.busy")}
        </span>
      }
      empty={g.max === 0 ? t("heatmap.empty") : undefined}
    >
      <div role="group" aria-label={t("heatmap.groupAria")} className="hidden gap-1 md:grid" style={cols}>
        <span />
        {g.hours.map((h) => (
          <span key={h} className="text-muted-foreground text-center text-[10px] tabular-nums">{h}</span>
        ))}
        {g.days.map((d) => (
          <div key={d.dow} className="contents">
            <span className="text-muted-foreground self-center text-[11px]">{d.day}</span>
            {d.cells.map((c) => {
              const on = cell?.dow === d.dow && cell.hour === c.hour;
              return (
                <button
                  key={c.hour}
                  type="button"
                  aria-label={c.aria}
                  aria-pressed={on}
                  onClick={() => setCell(on ? null : { dow: d.dow, hour: c.hour })}
                  className={cn("h-6 rounded-[4px] pointer-coarse:h-11", HEAT[c.level], FOCUS, on && "ring-foreground ring-2")}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-[2.25rem_repeat(4,minmax(0,1fr))] gap-1 md:hidden">
        <span />
        {partLabels(ax).map((p) => (
          <span key={p} className="text-muted-foreground text-center text-[11px]">{p}</span>
        ))}
        {g.parts.map((d) => (
          <div key={d.dow} className="contents">
            <span className="text-muted-foreground self-center text-[11px]">{d.day}</span>
            {d.cells.map((c, i) => (
              <span key={i} role="img" aria-label={c.aria} className={cn("h-6.5 rounded-[5px]", HEAT[c.level])} />
            ))}
          </div>
        ))}
      </div>
      <p aria-live="polite" className="text-sm">{text}</p>
      <DataTable
        caption={t("heatmap.caption")}
        head={[t("heatmap.headDay"), ...g.hours.map((h) => t("heatmap.hour", { hour: h }))]}
        rows={g.days.map((d) => [dayLong(d.dow, ax), ...d.cells.map((c) => c.n)])}
      />
    </SectionCard>
  );
}
