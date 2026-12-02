/* eslint-disable @next/next/no-img-element -- logo dari Storage, harus ikut tercetak. */
import { getTranslations } from "next-intl/server";

import { OrderSummary } from "@/components/orders/order-summary";
import { formatDateTime } from "@/lib/format";
import { publicMediaUrl } from "@/lib/media/url";
import type { OrderWithDetails } from "@/lib/orders/load";
import { CASHIER_CHANNELS, channelLabel } from "@/lib/orders/status";
import type { Invoice, OrderPayment } from "@/types/database";

/**
 * Invoice hanya dirender dari salinan di baris invoice dan pesanan, jadi
 * tidak berubah saat pengaturan merchant diubah. Selalu putih untuk cetak.
 * `locale` eksplisit (bahasa pesanan, bukan bahasa permintaan): dashboard bisa zh/ja, sedangkan
 * invoice dibaca pelanggan dalam id atau en.
 */
export async function InvoiceView({
  invoice,
  order,
  payment,
  locale = "id",
}: {
  invoice: Invoice;
  order: OrderWithDetails;
  payment: Pick<OrderPayment, "reference" | "gateway_transaction_id" | "channel" | "source" | "provider"> | null;
  locale?: "id" | "en";
}) {
  const t = await getTranslations({ locale, namespace: "table.invoice" });
  const ts = await getTranslations({ locale, namespace: "table.summary" });
  const { seller } = invoice;
  const channel = (value: string | null) =>
    CASHIER_CHANNELS.some((c) => c.value === value) ? t(`channels.${value as (typeof CASHIER_CHANNELS)[number]["value"]}`) : channelLabel(value);
  const rows: [string, string][] = [
    [t("number"), invoice.number],
    [t("date"), `${formatDateTime(invoice.issued_at, locale)} WIB`],
    [t("orderCode"), order.code],
    [t("table"), order.table_label],
    [t("guest"), order.customer_name],
    [t("paymentId"), payment?.reference ?? "-"],
    ...(payment?.gateway_transaction_id
      ? ([[t("gatewayId"), payment.gateway_transaction_id]] as [string, string][])
      : []),
    [
      t("paidVia"),
      payment?.source === "GATEWAY"
        ? t("paidOnline", { provider: payment.provider === "XENDIT" ? "Xendit" : "Midtrans", channel: channel(payment.channel) })
        : t("paidCashier", { channel: channel(payment?.channel ?? null) }),
    ],
  ];

  return (
    <article className="flex w-full flex-col gap-4 rounded-lg border border-neutral-300 bg-white p-6 text-neutral-900 print:border-0 print:p-0">
      <header className="flex flex-col items-center gap-1 text-center">
        {seller.logo_path ? (
          <img src={publicMediaUrl(seller.logo_path)} alt="" className="max-h-16 max-w-40 object-contain" />
        ) : null}
        <h2 className="text-lg font-semibold">{seller.name}</h2>
        {seller.address ? <p className="text-sm">{seller.address}</p> : null}
        {seller.contact ? <p className="text-sm">{seller.contact}</p> : null}
        {seller.tax_id ? <p className="text-sm">{t("taxId", { id: seller.tax_id })}</p> : null}
      </header>
      <p className="border-y border-neutral-300 py-2 text-center text-sm font-semibold">{t("heading")}</p>
      <dl className="flex flex-col gap-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt className="shrink-0 text-neutral-600">{label}</dt>
            <dd className="text-right break-all">{value}</dd>
          </div>
        ))}
      </dl>
      <OrderSummary
        order={order}
        locale={locale}
        labels={{ subtotal: ts("subtotal"), total: ts("total"), including: ts("including") }}
      />
      {order.status === "CANCELLED" ? <p className="text-sm font-semibold">{t("cancelledAfterPaid")}</p> : null}
      {seller.footer_note ? <p className="text-center text-sm whitespace-pre-line">{seller.footer_note}</p> : null}
    </article>
  );
}
