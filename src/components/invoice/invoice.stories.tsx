import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { bookingInvoiceDoc, orderReceiptDoc, type InvoiceBooking, type InvoiceDoc } from "@/lib/invoice/doc";
import type { Invoice, InvoiceSeller } from "@/types/database";

import { InvoiceA4 } from "./invoice-a4";
import { PrintToolbar } from "./print-toolbar";
import { Receipt } from "./receipt";

const seller: InvoiceSeller = {
  name: "Rias by Sekar",
  address: "Jl. Contoh No. 12, Jakarta Selatan",
  contact: "WhatsApp 0812-0000-0000",
  tax_id: null,
  footer_note: "Kebijakan: ubah jadwal gratis sampai H-1, maksimal 1 kali.",
  logo_path: null,
};

const booking: InvoiceBooking = {
  id: "7f3a21aa-0000-4000-8000-000000000001",
  status: "CONFIRMED",
  service_name: "Makeup Wisuda",
  service_price: 380000,
  duration_minutes: 90,
  start_datetime: "2026-11-21T03:00:00Z",
  end_datetime: "2026-11-21T04:30:00Z",
  customer_name: "Contoh Rina Lestari",
  customer_whatsapp: "6281200001101",
  staff_name: "Dewi",
  party_size: null,
  table_label: null,
  court_name: null,
  voucher_code: "WISUDA30",
  discount_amount: 30000,
  amount_due_now: 0,
  amount_due_on_site: 350000,
  paid_at: null,
  paid_on_site_at: null,
  paid_on_site_method: null,
  payment_reference: null,
  created_at: "2026-11-19T07:00:00Z",
};

const invoice: Invoice = {
  id: "inv-1",
  merchant_id: "m-1",
  order_id: null,
  booking_id: booking.id,
  number: "INV-202611-0123",
  payment_id: null,
  seller,
  issued_at: "2026-11-19T07:08:00Z",
};

const statusUrl = "https://marky.id/pesanan/contoh-token";
const make = (b: Partial<InvoiceBooking>, inv: Invoice | null) =>
  bookingInvoiceDoc({ booking: { ...booking, ...b }, invoice: inv, seller, statusUrl }) as InvoiceDoc;

const LUNAS = make(
  { status: "PAID", amount_due_now: 350000, amount_due_on_site: 0, paid_at: "2026-11-19T07:08:00Z", payment_reference: "ORD-7F3A21-1" },
  invoice,
);
const DP = make(
  { status: "PAID", amount_due_now: 100000, amount_due_on_site: 250000, paid_at: "2026-11-19T07:08:00Z", payment_reference: "ORD-7F3A21-1" },
  invoice,
);
const BELUM_BAYAR = make({}, null);
const DIBATALKAN = make(
  { status: "CANCELLED", amount_due_now: 100000, amount_due_on_site: 250000, paid_at: "2026-11-19T07:08:00Z" },
  invoice,
);
const PESANAN_MEJA = orderReceiptDoc({
  invoice: { ...invoice, booking_id: null, order_id: "o-1", seller: { ...seller, name: "Dapur Senja", footer_note: null } },
  order: {
    code: "ORD-4C21",
    table_label: "3",
    customer_name: "Tamu meja 3",
    status: "COMPLETED",
    subtotal: 80000,
    tax_name: "Pajak",
    tax_rate: 10,
    tax_inclusive: false,
    tax_amount: 8000,
    total: 88000,
    items: [
      { name: "Nasi goreng kampung", qty: 2, unit_price: 32000 },
      { name: "Es teh manis", qty: 2, unit_price: 8000 },
    ],
  },
  payment: { reference: "PAY-1", source: "CASHIER", channel: "TUNAI" },
});

const meta = {
  title: "Invoice/Dokumen",
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const page = (children: React.ReactNode) => <div className="min-h-svh bg-neutral-200 p-4">{children}</div>;

export const A4Lunas: Story = { render: () => page(<InvoiceA4 doc={LUNAS} />) };
export const A4DP: Story = { render: () => page(<InvoiceA4 doc={DP} />) };
export const A4BelumBayar: Story = { render: () => page(<InvoiceA4 doc={BELUM_BAYAR} />) };
export const A4Dibatalkan: Story = { render: () => page(<InvoiceA4 doc={DIBATALKAN} />) };

export const Struk80Lunas: Story = { render: () => page(<Receipt doc={LUNAS} width={80} />) };
export const Struk80DP: Story = { render: () => page(<Receipt doc={DP} width={80} />) };
export const Struk80BelumBayar: Story = { render: () => page(<Receipt doc={BELUM_BAYAR} width={80} />) };
export const Struk80Dibatalkan: Story = { render: () => page(<Receipt doc={DIBATALKAN} width={80} />) };
export const Struk58Lunas: Story = { render: () => page(<Receipt doc={LUNAS} width={58} />) };
export const Struk58DP: Story = { render: () => page(<Receipt doc={DP} width={58} />) };
export const Struk58BelumBayar: Story = { render: () => page(<Receipt doc={BELUM_BAYAR} width={58} />) };
export const Struk58Dibatalkan: Story = { render: () => page(<Receipt doc={DIBATALKAN} width={58} />) };
export const Struk80PesananMeja: Story = { render: () => page(<Receipt doc={PESANAN_MEJA} width={80} />) };

export const DenganToolbar: Story = {
  render: () =>
    page(
      <div className="mx-auto flex max-w-[794px] flex-col gap-4">
        <PrintToolbar format="a4" basePath="/dashboard/bookings/contoh/invoice" explicit backHref="/dashboard/bookings" />
        <InvoiceA4 doc={DP} />
      </div>,
    ),
};
