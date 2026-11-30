import { cancelRows, insightCancel, num } from "@/lib/analytics/view";
import type { Loss } from "@/lib/analytics/types";

import { Bar } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";

export function CancelBars({ loss }: { loss: Loss }) {
  const { total, rows } = cancelRows(loss);
  return (
    <SectionCard
      id="analitik-batal"
      title="Kenapa booking batal"
      sub={`${num(total)} booking batal`}
      empty={total === 0 ? "Belum ada booking batal di periode ini." : undefined}
      note={insightCancel(loss)}
    >
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <li key={r.category} className="flex flex-col gap-1 text-sm">
            <span className="flex justify-between gap-2">
              <span className="truncate">{r.label}</span>
              <strong className="tabular-nums">{num(r.n)}</strong>
            </span>
            <Bar width={r.width} color={r.color} />
          </li>
        ))}
      </ul>
      <DataTable caption="Booking batal per alasan" head={["Alasan", "Jumlah"]} rows={rows.map((r) => [r.label, num(r.n)])} />
    </SectionCard>
  );
}
