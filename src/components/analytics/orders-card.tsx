import { rpShort } from "@/lib/analytics/format";
import type { Orders } from "@/lib/analytics/types";
import { num } from "@/lib/analytics/view";

import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

/** Pesan dari meja; tidak dirender bila merchant tidak memakai pesan dari meja (data null). */
export function OrdersCard({ orders, filterOn = false }: { orders: Orders; filterOn?: boolean }) {
  const ax = useAx();
  const { t } = ax;
  if (!orders) return null;
  const stats = [
    [t("orders.revenue"), rpShort(orders.revenue, ax)],
    [t("orders.count"), num(orders.count, ax)],
    [t("orders.average"), orders.count > 0 ? rpShort(Math.round(orders.revenue / orders.count), ax) : "Rp0"],
    [t("orders.tax"), rpShort(orders.tax, ax)],
  ];
  return (
    <SectionCard
      id="analitik-pesan-meja"
      title={t("titles.orders")}
      sub={t("orders.sub")}
      filterOn={filterOn}
      empty={orders.count === 0 ? t("orders.empty") : undefined}
    >
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map(([k, v]) => (
          <div key={k} className="flex flex-col">
            <dt className="text-muted-foreground text-xs">{k}</dt>
            <dd className="font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {orders.top_items.length > 0 ? (
        <ol className="flex flex-col gap-1 text-sm">
          {orders.top_items.map((m) => (
            <li key={m.name} className="flex justify-between gap-2">
              <span className="truncate">{m.name}</span>
              <span className="text-muted-foreground tabular-nums">{t("orders.sold", { count: num(m.qty, ax) })}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </SectionCard>
  );
}
