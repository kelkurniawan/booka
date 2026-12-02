import { pctText, rate } from "@/lib/analytics/format";
import type { Notifications } from "@/lib/analytics/types";
import type { Color } from "@/lib/analytics/view";
import { num } from "@/lib/analytics/view";

import { Bar } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

// `key` = kunci katalog `analytics.notif.<key>` untuk nama kanal.
const CHANNEL: Record<Notifications[number]["channel"], { key: string; color: Color }> = {
  WHATSAPP: { key: "whatsapp", color: 1 },
  EMAIL: { key: "email", color: 2 },
  PUSH: { key: "push", color: 4 },
};

/** Semua jenis pesan otomatis (bukan hanya pengingat): SENT / (SENT + FAILED). */
export function NotifCard({
  notifications,
  filterOn = false,
  failedHref,
}: {
  notifications: Notifications;
  filterOn?: boolean;
  failedHref?: string;
}) {
  const ax = useAx();
  const { t } = ax;
  const rows = notifications.map((n) => {
    const whole = n.sent + n.failed;
    return { ...n, ...CHANNEL[n.channel], label: t(`notif.${CHANNEL[n.channel].key}`), whole, pct: pctText(rate(n.sent, whole), whole, ax), width: whole > 0 ? (n.sent / whole) * 100 : 0 };
  });
  const failed = rows.reduce((a, r) => a + r.failed, 0);
  const total = rows.reduce((a, r) => a + r.whole, 0);
  return (
    <SectionCard
      id="analitik-pesan-otomatis"
      title={t("titles.notif")}
      sub={t("notif.sub")}
      filterOn={filterOn}
      empty={total === 0 ? t("notif.empty") : undefined}
    >
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.channel} className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <span>{r.label}</span>
            <Bar width={r.width} color={r.color} />
            <strong className="text-right tabular-nums">{r.pct === t("format.notEnough") ? t("notif.sent", { count: r.sent }) : r.pct}</strong>
          </li>
        ))}
      </ul>
      {failed > 0 ? (
        failedHref ? (
          <a href={failedHref} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
            {t("notif.failedLink", { count: failed })}
          </a>
        ) : (
          <p className="text-sm">{t("notif.failed", { count: failed })}</p>
        )
      ) : null}
      <DataTable
        caption={t("notif.caption")}
        head={[t("notif.headChannel"), t("notif.headSent"), t("notif.headFailed"), t("notif.headSuccess")]}
        rows={rows.map((r) => [r.label, num(r.sent, ax), num(r.failed, ax), r.pct])}
      />
    </SectionCard>
  );
}
