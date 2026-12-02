import { rpFull, rpShort } from "@/lib/analytics/format";
import type { Channels } from "@/lib/analytics/types";
import { channelRows, num, type FunnelSummary } from "@/lib/analytics/view";

import { Bar, Swatch } from "./bar";
import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

const TH = "text-muted-foreground border-b px-2 py-1.5 text-xs font-medium whitespace-nowrap";
const TD = "border-b px-2 py-1.5 whitespace-nowrap tabular-nums";

/** Tabel kanal: kunjungan sampai bayar per sumber. Tabelnya sendiri sudah jadi tampilan teks. */
export function ChannelTable({
  channels,
  revenueByChannel,
  filterOn = false,
}: {
  channels: FunnelSummary["channels"];
  revenueByChannel: Channels["revenue_by_channel"];
  filterOn?: boolean;
}) {
  const ax = useAx();
  const { t } = ax;
  const rows = channelRows(channels, revenueByChannel, ax);
  return (
    <SectionCard
      id="analitik-kanal"
      title={t("titles.channel")}
      sub={t("channels.sub")}
      filterOn={filterOn}
      empty={rows.length === 0 ? t("channels.empty") : undefined}
      note={t("channels.note")}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th scope="col" className={TH}>{t("channels.headChannel")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("channels.headVisits")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("channels.headBookings")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("channels.headPaid")}</th>
              <th scope="col" className={TH}>{t("channels.headConversion")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("channels.headRevenue")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.name}>
                <th scope="row" className={`${TD} font-normal`}>
                  <span className="inline-flex items-center gap-1.5"><Swatch color={c.color} />{c.name}</span>
                </th>
                <td className={`${TD} text-right`}>{num(c.visits, ax)}</td>
                <td className={`${TD} text-right`}>{num(c.booked, ax)}</td>
                <td className={`${TD} text-right`}>{num(c.paid, ax)}</td>
                <td className={TD}>
                  <span className="flex items-center gap-2">
                    <Bar width={c.ratio * 100} color={c.color} className="w-12" />
                    <span className="text-xs">{c.cr}</span>
                  </span>
                </td>
                <td className={`${TD} text-right`} title={rpFull(c.revenue)}>{rpShort(c.revenue, ax)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
