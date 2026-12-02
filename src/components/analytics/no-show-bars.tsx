import { insightNoShow, noShowRows, num } from "@/lib/analytics/view";
import type { Loss } from "@/lib/analytics/types";
import { cn } from "@/lib/utils";

import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

/** Kolom per hari (HTML): persentase booking yang ditandai tidak datang. */
export function NoShowBars({ loss }: { loss: Loss }) {
  const ax = useAx();
  const { t } = ax;
  const rows = noShowRows(loss, ax);
  const marked = rows.reduce((a, r) => a + r.marked, 0);
  const max = Math.max(...rows.map((r) => r.ratio));
  return (
    <SectionCard
      id="analitik-tidak-datang"
      title={t("titles.noShow")}
      sub={t("noShow.sub")}
      empty={marked === 0 ? t("noShow.empty") : undefined}
      note={insightNoShow(loss, ax)}
    >
      <div
        role="img"
        aria-label={t("noShow.aria", { list: rows.map((r) => `${r.long} ${r.full}`).join(t("format.listSeparator")) })}
        className="grid h-32 grid-cols-7 items-end gap-1.5"
      >
        {rows.map((r) => (
          <span key={r.dow} className="flex h-full flex-col items-center justify-end gap-1">
            <span className="text-[11px] tabular-nums">{r.pct}</span>
            <span
              className={cn("block w-full rounded-t-[4px]", r.worst ? "bg-chart-3" : "bg-chart-3/40")}
              style={{ height: `${max > 0 ? (r.ratio / max) * 80 : 0}px` }}
            />
            <span className="text-muted-foreground text-[11px]">{r.day}</span>
          </span>
        ))}
      </div>
      <DataTable
        caption={t("noShow.caption")}
        head={[t("noShow.headDay"), t("noShow.headMarked"), t("noShow.headNoShow"), t("noShow.headPercent")]}
        rows={rows.map((r) => [r.long, num(r.marked, ax), num(r.no_show, ax), r.full])}
      />
    </SectionCard>
  );
}
