import { cancelRows, insightCancel, num } from "@/lib/analytics/view";
import type { Loss } from "@/lib/analytics/types";

import { Bar } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

export function CancelBars({ loss }: { loss: Loss }) {
  const ax = useAx();
  const { t } = ax;
  const { total, rows } = cancelRows(loss, ax);
  return (
    <SectionCard
      id="analitik-batal"
      title={t("titles.cancel")}
      sub={t("cancel.sub", { count: total })}
      empty={total === 0 ? t("cancel.empty") : undefined}
      note={insightCancel(loss, ax)}
    >
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <li key={r.category} className="flex flex-col gap-1 text-sm">
            <span className="flex justify-between gap-2">
              <span className="truncate">{r.label}</span>
              <strong className="tabular-nums">{num(r.n, ax)}</strong>
            </span>
            <Bar width={r.width} color={r.color} />
          </li>
        ))}
      </ul>
      <DataTable
        caption={t("cancel.caption")}
        head={[t("cancel.headReason"), t("cancel.headCount")]}
        rows={rows.map((r) => [r.label, num(r.n, ax)])}
      />
    </SectionCard>
  );
}
