import { rpFull, rpShort } from "@/lib/analytics/format";
import type { Resources } from "@/lib/analytics/types";
import { num, type Color } from "@/lib/analytics/view";
import { cn } from "@/lib/utils";

import { Bar, FOCUS } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

// Urutan papan: jeruk, madu, delima, plum, lalu abu (chart-6 khusus pesanan meja).
const COLORS: (Color | 0)[] = [1, 2, 3, 4, 0];

/**
 * Layanan teratas. Setiap baris tautan saringan; `hrefFor[service_id]` dihitung server
 * (analyticsHref), jadi tidak ada fungsi yang melintasi batas server ke client.
 */
export function TopServices({
  services,
  selectedId,
  hrefFor,
}: {
  services: Resources["services"];
  selectedId: string | null;
  hrefFor: Record<string, string>;
}) {
  const ax = useAx();
  const { t } = ax;
  const max = Math.max(0, ...services.map((s) => s.revenue));
  return (
    <SectionCard
      id="analitik-layanan"
      title={t("titles.services")}
      sub={t("services.sub")}
      empty={services.length === 0 ? t("services.empty") : undefined}
    >
      <div className="flex flex-col gap-1">
        {services.map((s, i) => {
          const on = s.service_id !== null && s.service_id === selectedId;
          const href = s.service_id ? hrefFor[s.service_id] : undefined;
          const cls = cn(
            "grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md border border-transparent px-2 py-1.5 text-sm md:grid-cols-[10rem_minmax(0,1fr)_6rem]",
            href && ["hover:bg-muted/60", FOCUS],
            on && "border-chart-1 bg-chart-1/10",
            selectedId && !on && "opacity-60",
          );
          const body = (
            <>
              <span className="truncate">{s.name}</span>
              <Bar width={max > 0 ? (s.revenue / max) * 100 : 0} color={on ? 1 : COLORS[i] ?? 0} className="col-span-2 row-start-2 md:col-span-1 md:row-start-auto" />
              <span className="flex flex-col items-end leading-tight tabular-nums">
                <strong>{rpShort(s.revenue, ax)}</strong>
                <span className="text-muted-foreground text-xs">{t("services.bookings", { count: s.confirmed })}</span>
              </span>
            </>
          );
          return href ? (
            <a key={s.service_id} href={href} aria-current={on ? "true" : undefined} className={cls}>
              {body}
            </a>
          ) : (
            <div key={s.service_id ?? `lainnya-${i}`} className={cls}>{body}</div>
          );
        })}
      </div>
      <DataTable
        caption={t("services.caption")}
        head={[t("services.headService"), t("services.headRevenue"), t("services.headBookings")]}
        rows={services.map((s) => [s.name, rpFull(s.revenue), num(s.confirmed, ax)])}
      />
    </SectionCard>
  );
}
