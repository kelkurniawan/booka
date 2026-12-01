import type { Channels } from "@/lib/analytics/types";
import { num } from "@/lib/analytics/view";

import { Bar } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";

export function LinkClicks({ links, filterOn = false }: { links: Channels["links"]; filterOn?: boolean }) {
  const total = links.reduce((a, l) => a + l.clicks, 0);
  const max = Math.max(0, ...links.map((l) => l.clicks));
  return (
    <SectionCard
      id="analitik-klik-tautan"
      title="Klik tautan di halaman bio"
      sub={`${num(total)} klik`}
      filterOn={filterOn}
      empty={total === 0 ? "Belum ada klik tautan di halaman bio." : undefined}
    >
      <ul className="flex flex-col gap-2">
        {links.map((l) => (
          <li key={l.link_id} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <span className="truncate">{l.label}</span>
            <Bar width={max > 0 ? (l.clicks / max) * 100 : 0} color={1} />
            <strong className="text-right tabular-nums">{num(l.clicks)}</strong>
          </li>
        ))}
      </ul>
      <DataTable caption="Klik per tautan" head={["Tautan", "Klik"]} rows={links.map((l) => [l.label, num(l.clicks)])} />
    </SectionCard>
  );
}
