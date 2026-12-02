import { rpShort } from "@/lib/analytics/format";
import type { Channels } from "@/lib/analytics/types";
import { num } from "@/lib/analytics/view";

import { SectionCard } from "./section-card";
import { useAx } from "./use-ax";

const TH = "text-muted-foreground border-b px-2 py-1.5 text-xs font-medium whitespace-nowrap";
const TD = "border-b px-2 py-1.5 text-right whitespace-nowrap tabular-nums";

export function VoucherTable({ vouchers, filterOn = false }: { vouchers: Channels["vouchers"]; filterOn?: boolean }) {
  const ax = useAx();
  const { t } = ax;
  return (
    <SectionCard
      id="analitik-voucher"
      title={t("titles.voucher")}
      sub={t("voucher.sub")}
      filterOn={filterOn}
      empty={vouchers.length === 0 ? t("voucher.empty") : undefined}
      note={t("voucher.note")}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th scope="col" className={TH}>{t("voucher.headCode")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("voucher.headUsed")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("voucher.headDiscount")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("voucher.headRevenue")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("voucher.headNew")}</th>
            </tr>
          </thead>
          <tbody>
            {vouchers.map((v) => (
              <tr key={v.voucher_id}>
                <th scope="row" className="border-b px-2 py-1.5 font-mono text-xs font-medium whitespace-nowrap">{v.code}</th>
                <td className={TD}>{num(v.used, ax)}</td>
                <td className={TD}>{rpShort(v.discount, ax)}</td>
                <td className={TD}>{rpShort(v.revenue, ax)}</td>
                <td className={TD}>{num(v.new_customers, ax)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
