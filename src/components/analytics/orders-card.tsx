import { rpShort } from "@/lib/analytics/format";
import type { Orders } from "@/lib/analytics/types";
import { num } from "@/lib/analytics/view";

import { SectionCard } from "./section-card";

/** Pesan dari meja; tidak dirender bila merchant tidak memakai pesan dari meja (data null). */
export function OrdersCard({ orders, filterOn = false }: { orders: Orders; filterOn?: boolean }) {
  if (!orders) return null;
  const stats = [
    ["Uang masuk", rpShort(orders.revenue)],
    ["Pesanan", num(orders.count)],
    ["Rata-rata", orders.count > 0 ? rpShort(Math.round(orders.revenue / orders.count)) : "Rp0"],
    ["Pajak", rpShort(orders.tax)],
  ];
  return (
    <SectionCard
      id="analitik-pesan-meja"
      title="Pesan dari meja"
      sub="Pesanan lewat QR meja yang sudah lunas"
      filterOn={filterOn}
      empty={orders.count === 0 ? "Belum ada pesanan lunas di periode ini." : undefined}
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
              <span className="text-muted-foreground tabular-nums">{num(m.qty)} terjual</span>
            </li>
          ))}
        </ol>
      ) : null}
    </SectionCard>
  );
}
