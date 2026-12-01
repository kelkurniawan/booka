import type { Timing } from "@/lib/analytics/types";
import { leadRows, num } from "@/lib/analytics/view";

import { Bar } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";

export function LeadTime({ lead }: { lead: Timing["lead"] }) {
  const rows = leadRows({ lead });
  const total = rows.reduce((a, r) => a + r.n, 0);
  return (
    <SectionCard
      id="analitik-jarak-pesan"
      title="Seberapa jauh hari mereka memesan"
      sub="Jarak antara booking dibuat dan jadwalnya"
      empty={total === 0 ? "Belum ada booking terkonfirmasi di rentang ini." : undefined}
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
      <DataTable caption="Jarak booking dibuat sampai jadwal" head={["Jarak", "Booking", "Bagian"]} rows={rows.map((r) => [r.label, num(r.n), r.pct])} />
    </SectionCard>
  );
}
