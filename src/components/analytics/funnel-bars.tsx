import { ROUTES } from "@/lib/routes";
import { funnelRows, type FunnelSummary } from "@/lib/analytics/view";
import { cn } from "@/lib/utils";

import { Bar } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

/** Funnel kunjungan sampai bayar, semua kanal (tidak kena saringan layanan). */
export function FunnelBars({ funnel, filterOn = false }: { funnel: FunnelSummary; filterOn?: boolean }) {
  const ax = useAx();
  const { t } = ax;
  const v = funnelRows(funnel, ax);
  const empty = v.rows[0].n === 0;
  return (
    <SectionCard
      id="analitik-funnel"
      title={t("titles.funnel")}
      sub={t("funnel.sub")}
      filterOn={filterOn}
      empty={
        empty ? (
          <div className="flex flex-col items-start gap-1">
            <p>{t("funnel.empty")}</p>
            <a href={ROUTES.ads} className="text-foreground inline-flex min-h-11 items-center font-medium underline underline-offset-4">
              {t("funnel.createAdLink")}
            </a>
          </div>
        ) : undefined
      }
      note={t("funnel.note")}
    >
      <ol className="flex flex-col gap-2">
        {v.rows.map((r, i) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm md:grid-cols-[9rem_minmax(0,1fr)_4rem_7rem]">
            <span className="truncate">{r.label}</span>
            <Bar width={Math.max(r.width, 2)} color={i === v.rows.length - 1 ? 4 : 1} className="col-span-2 row-start-2 h-3 md:col-span-1 md:row-start-auto" />
            <span className="flex items-baseline justify-end gap-2 tabular-nums md:contents">
              <strong className="md:text-right">{r.count}</strong>
              <span className={cn("text-xs md:text-right", r.worst ? "text-trend-bad font-semibold" : "text-muted-foreground")}>
                {r.drop}
                {r.worst ? <span className="sr-only">{t("funnel.worstSr")}</span> : null}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {v.insight ? <p className="text-sm">{v.insight}</p> : null}
      <DataTable
        caption={t("funnel.caption")}
        head={[t("funnel.headStep"), t("funnel.headCount"), t("funnel.headDrop")]}
        rows={v.rows.map((r) => [r.label, r.count, r.drop])}
      />
    </SectionCard>
  );
}
