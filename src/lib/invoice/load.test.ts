import assert from "node:assert/strict";
import { before, test } from "node:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import { fakeClient } from "../testing/fake-supabase";
import type { Database, Invoice } from "../../types/database";
import type { InvoiceBookingRow, loadBookingInvoiceDoc as LoadBookingInvoiceDoc } from "./load";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "test-anon-key-unit-test";

let load: typeof LoadBookingInvoiceDoc;
before(async () => {
  ({ loadBookingInvoiceDoc: load } = await import("./load"));
});

const row: InvoiceBookingRow = {
  id: "7f3a21aa-0000-4000-8000-000000000001",
  merchant_id: "m-1",
  access_token: "a".repeat(48),
  locale: null,
  status: "PAID",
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
  amount_due_now: 380000,
  amount_due_on_site: 0,
  paid_at: "2026-11-19T07:08:00Z",
  paid_on_site_at: null,
  paid_on_site_method: null,
  payment_reference: "ORD-1",
  created_at: "2026-11-19T07:00:00Z",
};

const invoice: Invoice = {
  id: "inv-1",
  merchant_id: "m-1",
  order_id: null,
  booking_id: row.id,
  number: "INV-202611-0001",
  payment_id: null,
  seller: { name: "Rias by Sekar", address: null, contact: null, tax_id: null, footer_note: null, logo_path: null },
  issued_at: "2026-11-19T07:08:00Z",
};

const client = () => fakeClient({ invoices: { data: invoice } }).client as unknown as SupabaseClient<Database>;

test("invoice dashboard mengikuti bahasa booking, bukan bahasa dashboard", async () => {
  const en = await load(client(), { ...row, locale: "en" });
  assert.equal(en?.locale, "en");
  assert.equal(en?.paid?.label, "Paid via QRIS");
  const id = await load(client(), { ...row, locale: "id" });
  assert.equal(id?.locale, "id");
  assert.equal(id?.paid?.label, "Dibayar lewat QRIS");
});

test("booking tanpa bahasa (booking lama, booking manual) mendapat invoice Indonesia", async () => {
  const doc = await load(client(), row);
  assert.equal(doc?.locale, "id");
  assert.equal(doc?.schedule?.day, "Sabtu, 21 November 2026");
});

test("halaman pelanggan memakai bahasa pengunjung, mengalahkan bahasa booking", async () => {
  const doc = await load(client(), { ...row, locale: "id" }, "en");
  assert.equal(doc?.locale, "en");
  assert.equal(doc?.schedule?.time, "10.00 to 11.30 WIB");
});
