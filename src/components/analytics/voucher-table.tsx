import { rpShort } from "@/lib/analytics/format";
import type { Channels } from "@/lib/analytics/types";
import { num } from "@/lib/analytics/view";

import { SectionCard } from "./section-card";

const TH = "text-muted-foreground border-b px-2 py-1.5 text-xs font-medium whitespace-nowrap";
const TD = "border-b px-2 py-1.5 text-right whitespace-nowrap tabular-nums";

export function VoucherTable({ vouchers, filterOn = false }: { vouchers: Channels["vouchers"]; filterOn?: boolean }) {
  return (
    <SectionCard
      id="analitik-voucher"
      title="Voucher"
      sub="Diskon yang diberikan dibanding uang yang dibawa"
      filterOn={filterOn}
      empty={vouchers.length === 0 ? "Belum ada voucher dipakai di periode ini." : undefined}
      note="Uang masuk dihitung saat booking dibayar."
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th scope="col" className={TH}>Kode</th>
              <th scope="col" className={`${TH} text-right`}>Dipakai</th>
              <th scope="col" className={`${TH} text-right`}>Diskon</th>
              <th scope="col" className={`${TH} text-right`}>Uang masuk</th>
              <th scope="col" className={`${TH} text-right`}>Baru</th>
            </tr>
          </thead>
          <tbody>
            {vouchers.map((v) => (
              <tr key={v.voucher_id}>
                <th scope="row" className="border-b px-2 py-1.5 font-mono text-xs font-medium whitespace-nowrap">{v.code}</th>
                <td className={TD}>{num(v.used)}</td>
                <td className={TD}>{rpShort(v.discount)}</td>
                <td className={TD}>{rpShort(v.revenue)}</td>
                <td className={TD}>{num(v.new_customers)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
