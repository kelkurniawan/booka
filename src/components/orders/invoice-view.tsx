/* eslint-disable @next/next/no-img-element -- logo dari Storage, harus ikut tercetak. */
import { OrderSummary } from "@/components/orders/order-summary";
import { formatDateTime } from "@/lib/format";
import { publicMediaUrl } from "@/lib/media/url";
import type { OrderWithDetails } from "@/lib/orders/load";
import { channelLabel } from "@/lib/orders/status";
import type { Invoice, OrderPayment } from "@/types/database";

/**
 * Invoice hanya dirender dari salinan di baris invoice dan pesanan, jadi
 * tidak berubah saat pengaturan merchant diubah. Selalu putih untuk cetak.
 */
export function InvoiceView({
  invoice,
  order,
  payment,
}: {
  invoice: Invoice;
  order: OrderWithDetails;
  payment: Pick<OrderPayment, "reference" | "gateway_transaction_id" | "channel" | "source" | "provider"> | null;
}) {
  const { seller } = invoice;
  const rows: [string, string][] = [
    ["Nomor", invoice.number],
    ["Tanggal", `${formatDateTime(invoice.issued_at)} WIB`],
    ["Kode pesanan", order.code],
    ["Meja", order.table_label],
    ["Nama tamu", order.customer_name],
    ["ID pembayaran", payment?.reference ?? "-"],
    ...(payment?.gateway_transaction_id
      ? ([["ID transaksi gateway", payment.gateway_transaction_id]] as [string, string][])
      : []),
    [
      "Dibayar lewat",
      payment?.source === "GATEWAY"
        ? `Online (${payment.provider === "XENDIT" ? "Xendit" : "Midtrans"}), ${channelLabel(payment.channel)}`
        : `Kasir, ${channelLabel(payment?.channel ?? null)}`,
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
        {seller.tax_id ? <p className="text-sm">NPWP {seller.tax_id}</p> : null}
      </header>
      <p className="border-y border-neutral-300 py-2 text-center text-sm font-semibold">INVOICE · LUNAS</p>
      <dl className="flex flex-col gap-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt className="shrink-0 text-neutral-600">{label}</dt>
            <dd className="text-right break-all">{value}</dd>
          </div>
        ))}
      </dl>
      <OrderSummary order={order} />
      {order.status === "CANCELLED" ? (
        <p className="text-sm font-semibold">Pesanan ini dibatalkan setelah dibayar.</p>
      ) : null}
      {seller.footer_note ? <p className="text-center text-sm whitespace-pre-line">{seller.footer_note}</p> : null}
    </article>
  );
}
