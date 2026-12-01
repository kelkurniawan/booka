import { insightNoShow, noShowRows, num } from "@/lib/analytics/view";
import type { Loss } from "@/lib/analytics/types";
import { cn } from "@/lib/utils";

import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";

/** Kolom per hari (HTML): persentase booking yang ditandai tidak datang. */
export function NoShowBars({ loss }: { loss: Loss }) {
  const rows = noShowRows(loss);
  const marked = rows.reduce((a, r) => a + r.marked, 0);
  const max = Math.max(...rows.map((r) => r.ratio));
  return (
    <SectionCard
      id="analitik-tidak-datang"
      title="Tidak datang per hari"
      sub="Persentase booking yang ditandai tidak datang"
      empty={marked === 0 ? "Tandai kehadiran di Booking setelah jadwal lewat supaya angka ini terisi." : undefined}
      note={insightNoShow(loss)}
    >
      <div
        role="img"
        aria-label={`Tidak datang: ${rows.map((r) => `${r.long} ${r.full}`).join(", ")}`}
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
        caption="Tidak datang per hari"
        head={["Hari", "Ditandai", "Tidak datang", "Persen"]}
        rows={rows.map((r) => [r.long, num(r.marked), num(r.no_show), r.full])}
      />
    </SectionCard>
  );
}
