import assert from "node:assert/strict";
import { test } from "node:test";

import { bookingCode } from "../booking/customer-manage";
import type { Invoice, InvoiceSeller } from "../../types/database";
import { bookingInvoiceDoc, orderReceiptDoc, parseInvoiceFormat, type InvoiceBooking } from "./doc";

const seller: InvoiceSeller = {
  name: "Rias by Sekar",
  address: "Jl. Contoh No. 12",
  contact: "WA 0812",
  tax_id: null,
  footer_note: "Terima kasih",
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
  customer_name: "Rina",
  customer_whatsapp: "6281200001101",
  staff_name: null,
  party_size: null,
  table_label: null,
  court_name: null,
  voucher_code: null,
  discount_amount: 0,
  amount_due_now: 0,
  amount_due_on_site: 380000,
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
  number: "INV-202611-0001",
  payment_id: null,
  seller: { ...seller, name: "Nama saat terbit" },
  issued_at: "2026-11-19T07:08:00Z",
};

const doc = (b: Partial<InvoiceBooking>, inv: Invoice | null = null) =>
  bookingInvoiceDoc({ booking: { ...booking, ...b }, invoice: inv, seller, statusUrl: "https://marky.id/pesanan/x" });

test("parseInvoiceFormat: format sah dipakai, lainnya a4", () => {
  assert.equal(parseInvoiceFormat("80"), "80");
  assert.equal(parseInvoiceFormat("58"), "58");
  assert.equal(parseInvoiceFormat("xx"), "a4");
  assert.equal(parseInvoiceFormat(undefined), "a4");
});

test("CONFIRMED belum bayar: Tagihan tanpa nomor dan cap", () => {
  const d = doc({});
  assert.ok(d);
  assert.equal(d.title, "Tagihan");
  assert.equal(d.number, null);
  assert.equal(d.stamp, null);
  assert.equal(d.paid, null);
  assert.equal(d.rest, 380000);
  assert.equal(d.code, bookingCode(booking.id));
  assert.equal(d.seller.name, "Rias by Sekar");
  assert.equal(d.issuedAt, booking.created_at);
});

test("PAID dengan sisa dan invoice: Invoice, DP dibayar, sisa benar, penjual dari invoice", () => {
  const d = doc(
    { status: "PAID", amount_due_now: 100000, amount_due_on_site: 280000, paid_at: "2026-11-19T07:08:00Z", payment_reference: "ORD-1" },
    invoice,
  );
  assert.ok(d);
  assert.equal(d.title, "Invoice");
  assert.equal(d.number, "INV-202611-0001");
  assert.equal(d.issuedAt, invoice.issued_at);
  assert.equal(d.stamp, "DP dibayar");
  assert.equal(d.paid?.amount, 100000);
  assert.equal(d.rest, 280000);
  assert.equal(d.total, 380000);
  assert.equal(d.paymentRef, "ORD-1");
  assert.equal(d.seller.name, "Nama saat terbit");
});

test("PAID lunas: cap Lunas, sisa 0", () => {
  const d = doc({ status: "PAID", amount_due_now: 380000, amount_due_on_site: 0, paid_at: "2026-11-19T07:08:00Z" }, invoice);
  assert.equal(d?.stamp, "Lunas");
  assert.equal(d?.rest, 0);
});

test("DP lalu sisa ditandai lunas di tempat: Lunas, dibayar penuh", () => {
  const d = doc(
    {
      status: "PAID",
      amount_due_now: 100000,
      amount_due_on_site: 280000,
      paid_at: "2026-11-19T07:08:00Z",
      paid_on_site_at: "2026-11-21T04:30:00Z",
      paid_on_site_method: "CASH",
    },
    invoice,
  );
  assert.equal(d?.stamp, "Lunas");
  assert.equal(d?.paid?.amount, 380000);
  assert.equal(d?.rest, 0);
});

test("CANCELLED dengan invoice: cap Dibatalkan, uang yang masuk tetap tercatat", () => {
  const d = doc({ status: "CANCELLED", amount_due_now: 100000, amount_due_on_site: 280000, paid_at: "2026-11-19T07:08:00Z" }, invoice);
  assert.ok(d);
  assert.equal(d.stamp, "Dibatalkan");
  assert.equal(d.title, "Invoice");
  assert.equal(d.paid?.amount, 100000);
  assert.equal(d.rest, 0);
});

test("REQUESTED: Tagihan dengan sisa seluruh harga", () => {
  const d = doc({ status: "REQUESTED", amount_due_now: 100000, amount_due_on_site: 280000 });
  assert.equal(d?.title, "Tagihan");
  assert.equal(d?.paid, null);
  assert.equal(d?.rest, 380000);
});

test("CANCELLED tanpa invoice: tidak ada dokumen (BK104)", () => {
  assert.equal(doc({ status: "CANCELLED" }), null);
});

test("voucher jadi baris negatif, total setelah diskon", () => {
  const d = doc({ voucher_code: "WISUDA30", discount_amount: 30000, amount_due_on_site: 350000 });
  assert.deepEqual(
    d?.lines.map((l) => [l.label, l.amount]),
    [
      ["Makeup Wisuda", 380000],
      ["Voucher WISUDA30", -30000],
    ],
  );
  assert.equal(d?.total, 350000);
});

test("staf, lapangan, dan meja masuk ke resource", () => {
  assert.equal(doc({ staff_name: "Dewi" })?.resource, "Dengan Dewi");
  assert.equal(doc({ court_name: "Lapangan 2", table_label: null })?.resource, "Lapangan 2");
  assert.equal(doc({ staff_name: "Dewi", table_label: "D5" })?.resource, "Dengan Dewi, Meja D5");
  assert.equal(doc({})?.resource, null);
});

test("orderReceiptDoc: item, pajak, dan lunas dari invoice pesanan meja", () => {
  const d = orderReceiptDoc({
    invoice: { ...invoice, booking_id: null, order_id: "o-1", seller },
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
        { name: "Nasi goreng", qty: 2, unit_price: 32000 },
        { name: "Es teh", qty: 2, unit_price: 8000 },
      ],
    },
    payment: { reference: "PAY-1", source: "CASHIER", channel: "TUNAI" },
  });
  assert.equal(d.kind, "order");
  assert.equal(d.title, "Invoice");
  assert.equal(d.code, "ORD-4C21");
  assert.equal(d.stamp, "Lunas");
  assert.equal(d.resource, "Meja 3");
  assert.deepEqual(d.lines.map((l) => l.amount), [64000, 16000]);
  assert.deepEqual(d.tax, { label: "Pajak 10%", amount: 8000 });
  assert.equal(d.total, 88000);
  assert.equal(d.paid?.amount, 88000);
  assert.equal(d.rest, 0);
  assert.equal(orderReceiptDoc({ ...baseOrder(), order: { ...baseOrder().order, status: "CANCELLED" } }).stamp, "Dibatalkan");
});

test("bahasa dokumen: bawaan id, en menerjemahkan teks dokumen tanpa mengubah angka", () => {
  const b = {
    status: "PAID" as const,
    amount_due_now: 100000,
    amount_due_on_site: 280000,
    paid_at: "2026-11-19T07:08:00Z",
    paid_on_site_at: "2026-11-21T04:30:00Z",
    paid_on_site_method: "CASH" as const,
    staff_name: "Dewi",
    table_label: "D5",
    party_size: 2,
    voucher_code: "WISUDA30",
    discount_amount: 30000,
  };
  const id = doc(b, invoice);
  assert.equal(id?.locale, "id");
  assert.equal(id?.paid?.label, "Dibayar lewat QRIS dan di tempat, Tunai");
  assert.equal(id?.paid?.method, "QRIS dan Tunai");
  assert.equal(id?.schedule?.day, "Sabtu, 21 November 2026");
  assert.equal(id?.schedule?.time, "10.00 sampai 11.30 WIB");
  assert.equal(id?.lines[0].detail, "1 jam 30 menit, 2 orang");
  assert.equal(id?.resource, "Dengan Dewi, Meja D5");

  const en = bookingInvoiceDoc({ booking: { ...booking, ...b }, invoice, seller, statusUrl: null, locale: "en" });
  assert.equal(en?.locale, "en");
  assert.equal(en?.paid?.label, "Paid via QRIS and on site, Cash");
  assert.equal(en?.paid?.method, "QRIS and Cash");
  assert.equal(en?.schedule?.day, "Saturday, November 21, 2026");
  assert.equal(en?.schedule?.time, "10.00 to 11.30 WIB");
  assert.deepEqual(
    en?.lines.map((l) => [l.label, l.detail, l.amount]),
    [
      ["Makeup Wisuda", "1 hr 30 min, 2 guests", 380000],
      ["Voucher WISUDA30", null, -30000],
    ],
  );
  assert.equal(en?.resource, "With Dewi, Table D5");
  // Nilai semantik sama di semua bahasa; teks tampilnya dari katalog saat dirender.
  assert.equal(en?.stamp, id?.stamp);
  assert.equal(en?.total, id?.total);
});

test("bahasa dokumen: bayar di tempat saja dan QRIS saja dalam en", () => {
  const onSite = bookingInvoiceDoc({
    booking: { ...booking, paid_on_site_at: "2026-11-21T04:30:00Z", paid_on_site_method: null },
    invoice,
    seller,
    statusUrl: null,
    locale: "en",
  });
  assert.deepEqual([onSite?.paid?.label, onSite?.paid?.method], ["Paid on site", "On site"]);
  const qris = bookingInvoiceDoc({
    booking: { ...booking, status: "PAID", amount_due_now: 380000, amount_due_on_site: 0, paid_at: "2026-11-19T07:08:00Z" },
    invoice,
    seller,
    statusUrl: null,
    locale: "en",
  });
  assert.deepEqual([qris?.paid?.label, qris?.paid?.method], ["Paid via QRIS", "QRIS online"]);
  assert.equal(doc({ duration_minutes: 60 })?.lines[0].detail, "1 jam");
  assert.equal(doc({ duration_minutes: 45 })?.lines[0].detail, "45 menit");
});

test("orderReceiptDoc tetap Indonesia (pesanan meja belum punya bahasa)", () => {
  assert.equal(orderReceiptDoc(baseOrder()).locale, "id");
});

function baseOrder() {
  return {
    invoice: { ...invoice, booking_id: null, order_id: "o-1" },
    order: {
      code: "ORD-1",
      table_label: "1",
      customer_name: "Tamu",
      status: "COMPLETED" as const,
      subtotal: 10000,
      tax_name: null,
      tax_rate: null,
      tax_inclusive: false,
      tax_amount: 0,
      total: 10000,
      items: [{ name: "Kopi", qty: 1, unit_price: 10000 }],
    },
    payment: null,
  };
}
