import { NOT_ENOUGH, pctText, rate } from "@/lib/analytics/format";
import type { Notifications } from "@/lib/analytics/types";
import { num, type Color } from "@/lib/analytics/view";

import { Bar } from "./bar";
import { DataTable } from "./data-table";
import { SectionCard } from "./section-card";

const CHANNEL: Record<Notifications[number]["channel"], { label: string; color: Color }> = {
  WHATSAPP: { label: "WhatsApp", color: 1 },
  EMAIL: { label: "Email", color: 2 },
  PUSH: { label: "Push", color: 4 },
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
  const rows = notifications.map((n) => {
    const whole = n.sent + n.failed;
    return { ...n, ...CHANNEL[n.channel], whole, pct: pctText(rate(n.sent, whole), whole), width: whole > 0 ? (n.sent / whole) * 100 : 0 };
  });
  const failed = rows.reduce((a, r) => a + r.failed, 0);
  const total = rows.reduce((a, r) => a + r.whole, 0);
  return (
    <SectionCard
      id="analitik-pesan-otomatis"
      title="Pesan otomatis terkirim"
      sub="Pengingat dan kabar booking ke pelanggan"
      filterOn={filterOn}
      empty={total === 0 ? "Belum ada pesan otomatis di periode ini." : undefined}
    >
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.channel} className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <span>{r.label}</span>
            <Bar width={r.width} color={r.color} />
            <strong className="text-right tabular-nums">{r.pct === NOT_ENOUGH ? `${num(r.sent)} terkirim` : r.pct}</strong>
          </li>
        ))}
      </ul>
      {failed > 0 ? (
        failedHref ? (
          <a href={failedHref} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
            {num(failed)} gagal terkirim, lihat detail
          </a>
        ) : (
          <p className="text-sm">{num(failed)} gagal terkirim</p>
        )
      ) : null}
      <DataTable
        caption="Pesan otomatis per kanal"
        head={["Kanal", "Terkirim", "Gagal", "Berhasil"]}
        rows={rows.map((r) => [r.label, num(r.sent), num(r.failed), r.pct])}
      />
    </SectionCard>
  );
}
