import { pctText, rpFull, rpShort } from "@/lib/analytics/format";
import type { Period } from "@/lib/analytics/params";
import type { Revenue } from "@/lib/analytics/types";
import { periodPhrase, type Color } from "@/lib/analytics/view";

import { FG, Swatch } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

// `labelKey` = kunci katalog `analytics.payment.<labelKey>`.
const METHODS: { key: keyof Revenue["methods"]; labelKey: string; color: Color }[] = [
  { key: "gateway", labelKey: "gateway", color: 1 },
  { key: "cash", labelKey: "cash", color: 2 },
  { key: "qris_cashier", labelKey: "qrisCashier", color: 3 },
  { key: "transfer", labelKey: "transfer", color: 4 },
  { key: "other", labelKey: "other", color: 6 },
];

/** Donut SVG (tanpa Recharts): bagian uang masuk per cara bayar, plus yang belum tertagih. */
export function PaymentDonut({
  revenue,
  period,
  owed,
}: {
  revenue: Revenue;
  period: Period;
  /** Tautan ke filter Sisa belum ditagih di Booking, dari owedLink. */
  owed?: { href: string; label: string };
}) {
  const ax = useAx();
  const { t } = ax;
  const total = METHODS.reduce((a, m) => a + revenue.methods[m.key], 0);
  const methods = METHODS.map((m) => ({ ...m, label: t(`payment.${m.labelKey}`) }));
  const rows = methods.map((m) => ({ ...m, v: revenue.methods[m.key], share: total > 0 ? revenue.methods[m.key] / total : 0 })).filter(
    (m) => m.v > 0,
  );
  const arcs = rows.map((m, i) => ({
    ...m,
    dash: `${m.share * 100} ${100 - m.share * 100}`,
    off: -rows.slice(0, i).reduce((a, r) => a + r.share * 100, 0),
  }));
  const online = total > 0 ? pctText(revenue.methods.gateway / total, total, ax) : "0%";
  return (
    <SectionCard
      id="analitik-cara-bayar"
      title={t("titles.payment")}
      sub={total > 0 ? t("payment.sub", { amount: rpShort(total, ax) }) : undefined}
      empty={total === 0 && revenue.owed === 0 && revenue.dp_held === 0 ? t("payment.empty", { period: periodPhrase(period, ax) }) : undefined}
    >
      {total > 0 ? (
        <div className="flex items-center gap-4">
          <svg
            viewBox="0 0 42 42"
            role="img"
            aria-label={rows.map((m) => `${m.label} ${pctText(m.share, total, ax)}`).join(t("format.listSeparator"))}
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
            <text x="21" y="25" textAnchor="middle" className="fill-muted-foreground text-[3px]">{t("payment.donutVia")}</text>
            <text x="21" y="28.5" textAnchor="middle" className="fill-muted-foreground text-[3px]">{t("payment.donutOnline")}</text>
          </svg>
          <ul className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
            {rows.map((m) => (
              <li key={m.key} className="flex items-center gap-2">
                <Swatch color={m.color} />
                <span className="min-w-0 flex-1">{m.label}</span>
                <strong className="tabular-nums">{pctText(m.share, total, ax)}</strong>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5 border-t pt-3 text-sm">
        <div className="flex justify-between gap-2">
          <span className="text-muted-foreground">{t("payment.owed")}</span>
          <strong className="tabular-nums">{rpShort(revenue.owed, ax)}</strong>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-muted-foreground">{t("payment.dpHeld")}</span>
          <strong className="tabular-nums">{rpShort(revenue.dp_held, ax)}</strong>
        </div>
        {owed && revenue.owed > 0 ? (
          <a href={owed.href} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
            {owed.label}
          </a>
        ) : null}
      </div>
      <DataTable
        caption={t("payment.caption")}
        head={[t("payment.headMethod"), t("payment.headRevenue"), t("payment.headShare")]}
        rows={methods.map((m) => [m.label, rpFull(revenue.methods[m.key]), total > 0 ? pctText(revenue.methods[m.key] / total, total, ax) : "0%"])}
      />
    </SectionCard>
  );
}
