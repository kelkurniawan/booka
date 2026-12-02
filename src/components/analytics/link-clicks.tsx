import type { Channels } from "@/lib/analytics/types";
import { num } from "@/lib/analytics/view";

import { Bar } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

export function LinkClicks({ links, filterOn = false }: { links: Channels["links"]; filterOn?: boolean }) {
  const ax = useAx();
  const { t } = ax;
  const total = links.reduce((a, l) => a + l.clicks, 0);
  const max = Math.max(0, ...links.map((l) => l.clicks));
  return (
    <SectionCard
      id="analitik-klik-tautan"
      title={t("titles.links")}
      sub={t("links.sub", { count: total })}
      filterOn={filterOn}
      empty={total === 0 ? t("links.empty") : undefined}
    >
      <ul className="flex flex-col gap-2">
        {links.map((l) => (
          <li key={l.link_id} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <span className="truncate">{l.label}</span>
            <Bar width={max > 0 ? (l.clicks / max) * 100 : 0} color={1} />
            <strong className="text-right tabular-nums">{num(l.clicks, ax)}</strong>
          </li>
        ))}
      </ul>
      <DataTable
        caption={t("links.caption")}
        head={[t("links.headLink"), t("links.headClicks")]}
        rows={links.map((l) => [l.label, num(l.clicks, ax)])}
      />
    </SectionCard>
  );
}
