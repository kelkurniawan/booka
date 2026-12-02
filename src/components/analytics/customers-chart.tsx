import type { Period } from "@/lib/analytics/params";
import type { Timing } from "@/lib/analytics/types";
import { bucketLabel, bucketUnit, num } from "@/lib/analytics/view";

import { Swatch } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

/** Kolom bertumpuk HTML: pelanggan baru (bawah) dan kembali (atas) per minggu atau bulan. */
export function CustomersChart({ customers, period }: { customers: Timing["customers"]; period: Period }) {
  const ax = useAx();
  const { t } = ax;
  const unit = period > 90 ? "month" : "week";
  const u = bucketUnit(unit, ax);
  const max = Math.max(0, ...customers.map((c) => c.new + c.returning));
  const neu = customers.reduce((a, c) => a + c.new, 0);
  const ret = customers.reduce((a, c) => a + c.returning, 0);
  const rows = customers.map((c) => ({ ...c, ...bucketLabel(c.start, unit, ax) }));
  return (
    <SectionCard
      id="analitik-pelanggan"
      title={t("titles.customers")}
      sub={t("customers.sub", { unit: u.name })}
      aside={
        <span className="flex gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5"><Swatch color={2} />{t("customers.legendNew")}</span>
          <span className="inline-flex items-center gap-1.5"><Swatch color={4} />{t("customers.legendReturning")}</span>
        </span>
      }
      empty={max === 0 ? t("customers.empty") : undefined}
    >
      <div
        role="img"
        aria-label={t("customers.aria", { unit: u.name, units: u.plural, count: customers.length, newCount: num(neu, ax), returning: num(ret, ax) })}
        className="flex h-32 items-end gap-1.5"
      >
        {rows.map((c) => (
          <span key={c.start} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className="flex w-full flex-col justify-end" style={{ height: `${max > 0 ? ((c.new + c.returning) / max) * 100 : 0}%` }}>
              <span className="bg-chart-4 block rounded-t-[3px]" style={{ flexGrow: c.returning }} />
              <span className="bg-chart-2 block" style={{ flexGrow: c.new }} />
            </span>
            <span className="text-muted-foreground truncate text-[10px]">{c.tick}</span>
          </span>
        ))}
      </div>
      <DataTable
        caption={t("customers.caption", { unit: u.name })}
        head={[u.head, t("customers.headNew"), t("customers.headReturning")]}
        rows={rows.map((c) => [c.full, num(c.new, ax), num(c.returning, ax)])}
      />
    </SectionCard>
  );
}
