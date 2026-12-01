import { pctText, rpFull, rpShort } from "@/lib/analytics/format";
import type { Period } from "@/lib/analytics/params";
import type { Revenue } from "@/lib/analytics/types";
import { periodPhrase, type Color } from "@/lib/analytics/view";

import { FG, Swatch } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";

const METHODS: { key: keyof Revenue["methods"]; label: string; color: Color }[] = [
  { key: "gateway", label: "QRIS online", color: 1 },
  { key: "cash", label: "Tunai di tempat", color: 2 },
  { key: "qris_cashier", label: "QRIS kasir", color: 3 },
  { key: "transfer", label: "Transfer", color: 4 },
  { key: "other", label: "Kartu dan lainnya", color: 6 },
];

/** Donut SVG (tanpa Recharts): bagian uang masuk per cara bayar, plus yang belum tertagih. */
export function PaymentDonut({ revenue, period, owedHref }: { revenue: Revenue; period: Period; owedHref?: string }) {
  const total = METHODS.reduce((a, m) => a + revenue.methods[m.key], 0);
  const rows = METHODS.map((m) => ({ ...m, v: revenue.methods[m.key], share: total > 0 ? revenue.methods[m.key] / total : 0 })).filter(
    (m) => m.v > 0,
  );
  const arcs = rows.map((m, i) => ({
    ...m,
    dash: `${m.share * 100} ${100 - m.share * 100}`,
    off: -rows.slice(0, i).reduce((a, r) => a + r.share * 100, 0),
  }));
  const online = total > 0 ? pctText(revenue.methods.gateway / total, total) : "0%";
  return (
    <SectionCard
      id="analitik-cara-bayar"
      title="Cara pelanggan membayar"
      sub={total > 0 ? `Dari ${rpShort(total)} yang sudah masuk` : undefined}
      empty={total === 0 && revenue.owed === 0 && revenue.dp_held === 0 ? `Belum ada pembayaran dalam ${periodPhrase(period)}.` : undefined}
    >
      {total > 0 ? (
        <div className="flex items-center gap-4">
          <svg
            viewBox="0 0 42 42"
            role="img"
            aria-label={rows.map((m) => `${m.label} ${pctText(m.share, total)}`).join(", ")}
            className="size-28 shrink-0 md:size-32"
          >
            <circle cx="21" cy="21" r="15.915" fill="none" strokeWidth="7" stroke="currentColor" className="text-muted" />
            {arcs.map((a) => (
              <circle
                key={a.key}
                cx="21"
                cy="21"
                r="15.915"
                fill="none"
                strokeWidth="7"
                stroke="currentColor"
                className={FG[a.color]}
                strokeDasharray={a.dash}
                strokeDashoffset={a.off}
                transform="rotate(-90 21 21)"
              />
            ))}
            <text x="21" y="20" textAnchor="middle" className="fill-foreground text-[7px] font-semibold">{online}</text>
            <text x="21" y="25" textAnchor="middle" className="fill-muted-foreground text-[3px]">lewat</text>
            <text x="21" y="28.5" textAnchor="middle" className="fill-muted-foreground text-[3px]">QRIS online</text>
          </svg>
          <ul className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
            {rows.map((m) => (
              <li key={m.key} className="flex items-center gap-2">
                <Swatch color={m.color} />
                <span className="min-w-0 flex-1">{m.label}</span>
                <strong className="tabular-nums">{pctText(m.share, total)}</strong>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5 border-t pt-3 text-sm">
        <div className="flex justify-between gap-2">
          <span className="text-muted-foreground">Belum ditagih di tempat</span>
          <strong className="tabular-nums">{rpShort(revenue.owed)}</strong>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-muted-foreground">DP diterima, sisa di tempat</span>
          <strong className="tabular-nums">{rpShort(revenue.dp_held)}</strong>
        </div>
        {/* Tanpa angka: halaman Booking belum punya saringan yang persis sama dengan "belum ditagih". */}
        {owedHref && revenue.owed > 0 ? (
          <a href={owedHref} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
            Tagih di Booking
          </a>
        ) : null}
      </div>
      <DataTable
        caption="Uang masuk per cara bayar"
        head={["Cara bayar", "Uang masuk", "Bagian"]}
        rows={METHODS.map((m) => [m.label, rpFull(revenue.methods[m.key]), total > 0 ? pctText(revenue.methods[m.key] / total, total) : "0%"])}
      />
    </SectionCard>
  );
}
