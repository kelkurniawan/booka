import type { Period } from "@/lib/analytics/params";
import type { Timing } from "@/lib/analytics/types";
import { bucketLabel, num } from "@/lib/analytics/view";

import { Swatch } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";

/** Kolom bertumpuk HTML: pelanggan baru (bawah) dan kembali (atas) per minggu atau bulan. */
export function CustomersChart({ customers, period }: { customers: Timing["customers"]; period: Period }) {
  const unit = period > 90 ? "month" : "week";
  const name = unit === "month" ? "bulan" : "minggu";
  const max = Math.max(0, ...customers.map((c) => c.new + c.returning));
  const neu = customers.reduce((a, c) => a + c.new, 0);
  const ret = customers.reduce((a, c) => a + c.returning, 0);
  const rows = customers.map((c) => ({ ...c, ...bucketLabel(c.start, unit) }));
  return (
    <SectionCard
      id="analitik-pelanggan"
      title="Pelanggan baru dan kembali"
      sub={`Per ${name}, dihitung dari nomor WhatsApp`}
      aside={
        <span className="flex gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5"><Swatch color={2} />Baru</span>
          <span className="inline-flex items-center gap-1.5"><Swatch color={4} />Kembali</span>
        </span>
      }
      empty={max === 0 ? "Belum ada booking terkonfirmasi di rentang ini." : undefined}
    >
      <div
        role="img"
        aria-label={`Pelanggan per ${name}, ${customers.length} ${name} terakhir: ${num(neu)} baru, ${num(ret)} kembali`}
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
        caption={`Pelanggan baru dan kembali per ${name}`}
        head={[name[0].toUpperCase() + name.slice(1), "Baru", "Kembali"]}
        rows={rows.map((c) => [c.full, num(c.new), num(c.returning)])}
      />
    </SectionCard>
  );
}
