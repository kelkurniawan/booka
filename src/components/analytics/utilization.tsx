import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Resources } from "@/lib/analytics/types";
import { insightUtil, utilRows, type UtilGroup } from "@/lib/analytics/view";

import { Bar } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";

function Rows({ g }: { g: UtilGroup }) {
  const note = insightUtil(g);
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {g.rows.map((u) => (
          <li key={u.id} className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_3rem] items-center gap-3 text-sm">
            <span className="truncate">{u.name}</span>
            <Bar width={u.ratio * 100} color={u.color} className="h-3" />
            <strong className="text-right tabular-nums">{u.pct}</strong>
          </li>
        ))}
      </ul>
      {note ? <p className="text-muted-foreground text-xs">{note}</p> : null}
      <DataTable caption={g.title} head={["Nama", "Terisi", "Jam"]} rows={g.rows.map((u) => [u.name, u.pct || "Belum bisa dihitung", u.detail])} />
    </div>
  );
}

/** Staf, lapangan, atau meja terisi; hanya jenis yang dipakai merchant. Lebih dari satu = tab. */
export function Utilization({ resources }: { resources: Resources }) {
  const groups = utilRows(resources);
  if (groups.length === 0) return null;
  return (
    <SectionCard id="analitik-terisi" title={groups.length === 1 ? groups[0].title : "Terisi"} sub="Jam terisi dibanding jam buka">
      {groups.length === 1 ? (
        <Rows g={groups[0]} />
      ) : (
        <Tabs defaultValue={groups[0].kind}>
          <TabsList>
            {groups.map((g) => (
              <TabsTrigger key={g.kind} value={g.kind} className="pointer-coarse:min-h-11">{g.title}</TabsTrigger>
            ))}
          </TabsList>
          {groups.map((g) => (
            <TabsContent key={g.kind} value={g.kind}>
              <Rows g={g} />
            </TabsContent>
          ))}
        </Tabs>
      )}
    </SectionCard>
  );
}
