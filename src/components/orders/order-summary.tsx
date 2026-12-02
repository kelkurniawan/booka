import { formatRupiah } from "@/lib/format";
import type { OrderWithDetails } from "@/lib/orders/load";
import { taxLabel } from "@/lib/orders/totals";

export type OrderSummaryLabels = { subtotal: string; total: string; including: string };

/**
 * Rincian item, pajak, dan total; dipakai halaman status dan invoice. Teks datang dari pemanggil
 * (bukan hook), supaya aman dipakai dashboard yang bisa berbahasa zh/ja.
 */
export function OrderSummary({
  order,
  labels,
  locale = "id",
}: {
  order: OrderWithDetails;
  labels: OrderSummaryLabels;
  locale?: "id" | "en";
}) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <ul className="flex flex-col gap-2">
        {order.items.map((item) => (
          <li key={item.id} className="flex justify-between gap-3">
            <span>
              {item.qty}× {item.name}
              <span className="block text-xs opacity-70">
                {formatRupiah(item.unit_price)}
                {item.note ? ` · ${item.note}` : ""}
              </span>
            </span>
            <span className="tabular-nums">{formatRupiah(item.unit_price * item.qty)}</span>
          </li>
        ))}
      </ul>
      <dl className="flex flex-col gap-1 border-t pt-2">
        <div className="flex justify-between">
          <dt>{labels.subtotal}</dt>
          <dd>{formatRupiah(order.subtotal)}</dd>
        </div>
        {order.tax_name && order.tax_rate !== null ? (
          <div className="flex justify-between">
            <dt>{taxLabel(order.tax_name, order.tax_rate, order.tax_inclusive, locale, labels.including)}</dt>
            <dd>{formatRupiah(order.tax_amount)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between text-base font-semibold">
          <dt>{labels.total}</dt>
          <dd>{formatRupiah(order.total)}</dd>
        </div>
      </dl>
    </div>
  );
}
