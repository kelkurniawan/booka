import { bookingCode } from "@/lib/booking/customer-manage";
import { ON_SITE_METHOD_LABEL } from "@/lib/booking/payment-mode";
import { paymentState } from "@/lib/booking/payment-state";
import { formatDuration, formatLongDate, formatTime } from "@/lib/format";
import { channelLabel } from "@/lib/orders/status";
import { taxLabel } from "@/lib/orders/totals";
import type { Booking, Invoice, InvoiceSeller, Order, OrderItem, OrderPayment } from "@/types/database";

export type InvoiceFormat = "a4" | "80" | "58";

export const INVOICE_FORMATS: readonly InvoiceFormat[] = ["a4", "80", "58"];

export function parseInvoiceFormat(raw: string | undefined): InvoiceFormat {
  return INVOICE_FORMATS.find((f) => f === raw) ?? "a4";
}

/**
 * Isi dokumen yang sudah jadi: A4 dan struk hanya menata ulang ini, tidak
 * menghitung apa pun. Booking tanpa invoice tampil sebagai "Tagihan".
 */
export type InvoiceDoc = {
  kind: "booking" | "order";
  title: "Invoice" | "Tagihan";
  number: string | null;
  /** Tanggal terbit invoice, atau tanggal booking dibuat untuk Tagihan. */
  issuedAt: string;
  code: string;
  stamp: "Lunas" | "DP dibayar" | "Dibatalkan" | null;
  seller: InvoiceSeller;
  customer: { name: string; whatsapp: string | null };
  schedule: { day: string; time: string } | null;
  resource: string | null;
  lines: { label: string; detail: string | null; amount: number }[];
  /** Pajak pesanan meja; null untuk booking. */
  tax: { label: string; amount: number } | null;
  total: number;
  paid: { label: string; method: string; at: string | null; amount: number } | null;
  rest: number;
  paymentRef: string | null;
  footer: string | null;
  statusUrl: string | null;
};

export type InvoiceBooking = Pick<
  Booking,
  | "id"
  | "status"
  | "service_name"
  | "service_price"
  | "duration_minutes"
  | "start_datetime"
  | "end_datetime"
  | "customer_name"
  | "customer_whatsapp"
  | "staff_name"
  | "party_size"
  | "table_label"
  | "court_name"
  | "voucher_code"
  | "discount_amount"
  | "amount_due_now"
  | "amount_due_on_site"
  | "paid_at"
  | "paid_on_site_at"
  | "paid_on_site_method"
  | "payment_reference"
  | "created_at"
>;

const hhmm = (iso: string) => formatTime(iso).replace(":", ".");

function bookingPaid(b: InvoiceBooking, effectiveStatus: Booking["status"], amount: number): InvoiceDoc["paid"] {
  if (amount <= 0) return null;
  const online = effectiveStatus === "PAID" && Number(b.amount_due_now) > 0;
  const onSite = b.paid_on_site_at !== null && Number(b.amount_due_on_site) > 0;
  const method = b.paid_on_site_method ? ON_SITE_METHOD_LABEL[b.paid_on_site_method] : null;
  if (online && onSite) {
    return {
      label: `Dibayar lewat QRIS dan di tempat${method ? `, ${method}` : ""}`,
      method: `QRIS dan ${method ?? "di tempat"}`,
      at: b.paid_on_site_at,
      amount,
    };
  }
  if (onSite) {
    return {
      label: `Dibayar di tempat${method ? `, ${method}` : ""}`,
      method: method ? `${method} di tempat` : "Di tempat",
      at: b.paid_on_site_at,
      amount,
    };
  }
  return { label: "Dibayar lewat QRIS", method: "QRIS online", at: b.paid_at, amount };
}

/** null bila booking dibatalkan sebelum ada pembayaran (BK104): tidak ada dokumen. */
export function bookingInvoiceDoc(input: {
  booking: InvoiceBooking;
  invoice: Invoice | null;
  /** Identitas penjual dari pengaturan, dipakai selama invoice belum terbit. */
  seller: InvoiceSeller;
  statusUrl: string | null;
}): InvoiceDoc | null {
  const { booking: b, invoice } = input;
  const cancelled = b.status === "CANCELLED";
  if (cancelled && !invoice) return null;

  // Booking batal dinilai dari keadaan bayarnya sebelum batal, supaya uang yang sudah masuk tetap tercatat.
  const effective = cancelled ? (b.paid_at ? "PAID" : "CONFIRMED") : b.status;
  const pay = paymentState({
    status: effective,
    amountDueNow: Number(b.amount_due_now),
    amountDueOnSite: Number(b.amount_due_on_site),
    paidOnSiteAt: b.paid_on_site_at,
  });
  const total = Number(b.amount_due_now) + Number(b.amount_due_on_site);
  const paid = pay ? bookingPaid(b, effective, pay.paid) : null;
  const rest = cancelled || !pay ? 0 : pay.group === "PERMINTAAN" ? total : pay.rest;

  const stamp: InvoiceDoc["stamp"] = !invoice
    ? null
    : cancelled
      ? "Dibatalkan"
      : pay?.group === "LUNAS"
        ? "Lunas"
        : pay?.group === "DP"
          ? "DP dibayar"
          : null;

  const detail = [formatDuration(b.duration_minutes), b.party_size ? `${b.party_size} orang` : null]
    .filter(Boolean)
    .join(", ");
  const lines: InvoiceDoc["lines"] = [{ label: b.service_name, detail: detail || null, amount: Number(b.service_price) }];
  if (Number(b.discount_amount) > 0) {
    lines.push({ label: `Voucher ${b.voucher_code ?? ""}`.trim(), detail: null, amount: -Number(b.discount_amount) });
  }
  const resource =
    [b.staff_name ? `Dengan ${b.staff_name}` : null, b.court_name, b.table_label ? `Meja ${b.table_label}` : null]
      .filter(Boolean)
      .join(", ") || null;
  const seller = invoice?.seller ?? input.seller;

  return {
    kind: "booking",
    title: invoice ? "Invoice" : "Tagihan",
    number: invoice?.number ?? null,
    issuedAt: invoice?.issued_at ?? b.created_at,
    code: bookingCode(b.id),
    stamp,
    seller,
    customer: { name: b.customer_name, whatsapp: b.customer_whatsapp },
    schedule: {
      day: formatLongDate(b.start_datetime),
      time: `${hhmm(b.start_datetime)} sampai ${hhmm(b.end_datetime)} WIB`,
    },
    resource,
    lines,
    tax: null,
    total,
    paid,
    rest,
    paymentRef: b.payment_reference,
    footer: seller.footer_note,
    statusUrl: input.statusUrl,
  };
}

/** Struk untuk invoice pesanan meja; isinya sama dengan InvoiceView. */
export function orderReceiptDoc(input: {
  invoice: Invoice;
  order: Pick<
    Order,
    "code" | "table_label" | "customer_name" | "status" | "subtotal" | "tax_name" | "tax_rate" | "tax_inclusive" | "tax_amount" | "total"
  > & { items: Pick<OrderItem, "name" | "qty" | "unit_price">[] };
  payment: Pick<OrderPayment, "reference" | "source" | "channel"> | null;
}): InvoiceDoc {
  const { invoice, order, payment } = input;
  const total = Number(order.total);
  return {
    kind: "order",
    title: "Invoice",
    number: invoice.number,
    issuedAt: invoice.issued_at,
    code: order.code,
    stamp: order.status === "CANCELLED" ? "Dibatalkan" : "Lunas",
    seller: invoice.seller,
    customer: { name: order.customer_name, whatsapp: null },
    schedule: null,
    resource: `Meja ${order.table_label}`,
    lines: order.items.map((i) => ({
      label: i.name,
      detail: `${i.qty} x ${Number(i.unit_price).toLocaleString("id-ID")}`,
      amount: Number(i.unit_price) * i.qty,
    })),
    tax:
      order.tax_name && order.tax_rate !== null
        ? { label: taxLabel(order.tax_name, order.tax_rate, order.tax_inclusive), amount: Number(order.tax_amount) }
        : null,
    total,
    paid: {
      label: "Dibayar",
      method: `${payment?.source === "GATEWAY" ? "Online" : "Kasir"}, ${channelLabel(payment?.channel ?? null)}`,
      at: invoice.issued_at,
      amount: total,
    },
    rest: 0,
    paymentRef: payment?.reference ?? null,
    footer: invoice.seller.footer_note,
    statusUrl: null,
  };
}
