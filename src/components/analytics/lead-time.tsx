import type { Timing } from "@/lib/analytics/types";
import { leadRows, num } from "@/lib/analytics/view";

import { Bar } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

export function LeadTime({ lead }: { lead: Timing["lead"] }) {
  const ax = useAx();
  const { t } = ax;
  const rows = leadRows({ lead }, ax);
  const total = rows.reduce((a, r) => a + r.n, 0);
  return (
    <SectionCard
      id="analitik-jarak-pesan"
      title={t("titles.lead")}
      sub={t("lead.sub")}
      empty={total === 0 ? t("lead.empty") : undefined}
    >
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <span className="truncate">{r.label}</span>
            <Bar width={r.width} color={r.color} className="h-3" />
            <strong className="text-right tabular-nums">{r.value}</strong>
          </li>
        ))}
      </ul>
      <DataTable
        caption={t("lead.caption")}
        head={[t("lead.headDistance"), t("lead.headBookings"), t("lead.headShare")]}
        rows={rows.map((r) => [r.label, num(r.n, ax), r.pct])}
      />
    </SectionCard>
  );
}
