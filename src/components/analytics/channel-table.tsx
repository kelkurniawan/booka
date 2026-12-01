import { rpFull, rpShort } from "@/lib/analytics/format";
import type { Channels } from "@/lib/analytics/types";
import { channelRows, num, type FunnelSummary } from "@/lib/analytics/view";

import { Bar, Swatch } from "./bar";
import { SectionCard } from "./section-card";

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
  const rows = channelRows(channels, revenueByChannel);
  return (
    <SectionCard
      id="analitik-kanal"
      title="Kanal"
      sub="Kunjungan sampai bayar, per sumber"
      filterOn={filterOn}
      empty={rows.length === 0 ? "Belum ada kunjungan tercatat." : undefined}
      note="Pesanan meja tidak punya kanal dan tidak masuk tabel ini."
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th scope="col" className={TH}>Kanal</th>
              <th scope="col" className={`${TH} text-right`}>Kunjungan</th>
              <th scope="col" className={`${TH} text-right`}>Booking</th>
              <th scope="col" className={`${TH} text-right`}>Dibayar</th>
              <th scope="col" className={TH}>Jadi bayar</th>
              <th scope="col" className={`${TH} text-right`}>Uang masuk</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.name}>
                <th scope="row" className={`${TD} font-normal`}>
                  <span className="inline-flex items-center gap-1.5"><Swatch color={c.color} />{c.name}</span>
                </th>
                <td className={`${TD} text-right`}>{num(c.visits)}</td>
                <td className={`${TD} text-right`}>{num(c.booked)}</td>
                <td className={`${TD} text-right`}>{num(c.paid)}</td>
                <td className={TD}>
                  <span className="flex items-center gap-2">
                    <Bar width={c.ratio * 100} color={c.color} className="w-12" />
                    <span className="text-xs">{c.cr}</span>
                  </span>
                </td>
                <td className={`${TD} text-right`} title={rpFull(c.revenue)}>{rpShort(c.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
