import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { formatRupiah } from "@/lib/format";
import { merchantLocale } from "./dispatch";
import {
  customerPaidWhatsapp,
  merchantConfirmedEmail,
  merchantConfirmedWhatsapp,
  merchantCustomerCancelledEmail,
  merchantCustomerCancelledWhatsapp,
  merchantPaidEmail,
  merchantPaidWhatsapp,
  merchantRequestedEmail,
  merchantRequestedWhatsapp,
  merchantRescheduledEmail,
  merchantRescheduledWhatsapp,
  type BookingMessageData,
} from "./templates";

const base: BookingMessageData = {
  bookingId: "11111111-1111-1111-1111-111111111111",
  merchantName: "Studio Mawar",
  merchantWhatsapp: "+6281234567890",
  customerName: "Rina",
  customerWhatsapp: "+6289876543210",
  serviceName: "Makeup Wisuda",
  servicePrice: 150000,
  // 10:30 UTC = 17:30 WIB.
  startDatetime: "2026-08-19T10:30:00.000Z",
  endDatetime: "2026-08-19T11:30:00.000Z",
  statusUrl: "https://marky.id/pesanan/abc",
  dashboardUrl: "https://marky.id/dashboard/bookings",
  amountDueNow: 150000,
  amountDueOnSite: 0,
  respondBefore: null,
};
const full: BookingMessageData = {
  ...base,
  amountDueOnSite: 50000,
  respondBefore: "2026-08-18T10:30:00.000Z",
  staffName: "Dewi",
  partySize: 4,
  tableLabel: "D5",
  customerNote: "Dekat jendela",
};
const OLD = "2026-08-18T10:30:00.000Z";
const INDONESIAN =
  /\b(Booking baru|Pelanggan|Jadwal|Layanan|Dibayar|Sisa di tempat|Bayar di tempat|Jawab sebelum|Setujui|Lihat di dashboard|Buka dashboard|Catatan|orang|Meja|Staf|membatalkan|mengubah|sudah)\b/;
const PROPER = /Studio Mawar|Makeup Wisuda|Rina|Dewi|Dekat jendela|D5/g;

test("WA merchant ja: Jepang, nominal Rp dan jam WIB sama dengan id", () => {
  const ja = merchantPaidWhatsapp(base, "ja");
  assert.match(ja, /新しい予約/);
  for (const text of [ja, merchantPaidWhatsapp(base, "id")]) {
    assert.ok(text.includes(formatRupiah(150000)) && text.includes("17:30 WIB"));
  }
});

test("templat merchant en/zh/ja tanpa kata Indonesia; Rp, WIB, tautan, nama tetap", () => {
  for (const locale of ["en", "zh", "ja"] as const) {
    const emails = [
      merchantPaidEmail(full, locale),
      merchantConfirmedEmail(full, locale),
      merchantRequestedEmail(full, locale),
      merchantRescheduledEmail(full, OLD, locale),
      merchantCustomerCancelledEmail(full, locale),
    ];
    const texts = [
      merchantPaidWhatsapp(full, locale),
      merchantConfirmedWhatsapp(full, locale),
      merchantRequestedWhatsapp(full, locale),
      merchantRescheduledWhatsapp(full, OLD, locale),
      merchantCustomerCancelledWhatsapp(full, locale),
      ...emails.flatMap((e) => [e.subject, e.text, e.html.replace(/<[^>]*>/g, "")]),
    ];
    for (const text of texts) {
      assert.doesNotMatch(text.replace(PROPER, ""), INDONESIAN, `${locale}: ${text}`);
      assert.doesNotMatch(text, /notify\./);
    }
    const wa = merchantPaidWhatsapp(full, locale);
    assert.ok(wa.includes(formatRupiah(50000)) && wa.includes("17:30 WIB") && wa.includes(full.dashboardUrl));
    assert.ok(emails[0].html.includes("<strong>Studio Mawar</strong>"));
  }
});

test("WA pelanggan tetap Indonesia", () => {
  assert.match(customerPaidWhatsapp(base), /^Halo Rina, pembayaran untuk \*Makeup Wisuda\*/);
});

test("locale merchant: zh dipakai, null atau tak dikenal jatuh ke id", () => {
  assert.equal(merchantLocale({ locale: "zh" }), "zh");
  assert.equal(merchantLocale({ locale: null }), "id");
  assert.equal(merchantLocale({ locale: "xx" as never }), "id");
});

test("keluaran id identik dengan templat lama (75be8fb)", () => {
  const golden = JSON.parse(readFileSync(new URL("./id-golden.json", import.meta.url), "utf8"));
  assert.deepEqual(merchantConfirmedEmail(full), golden.confirmedEmail);
  assert.deepEqual(merchantRequestedEmail(full), golden.requestedEmail);
  assert.deepEqual(merchantCustomerCancelledEmail(full), golden.cancelledEmail);
  assert.equal(merchantCustomerCancelledWhatsapp(full), golden.cancelledWa);
  assert.deepEqual(merchantRescheduledEmail(full, OLD), golden.rescheduledEmail);
  assert.equal(merchantRescheduledWhatsapp(full, OLD), golden.rescheduledWa);
});

test("nama merchant ber-$ tidak rusak di html email", () => {
  for (const locale of ["id", "en", "zh", "ja"] as const) {
    const html = merchantPaidEmail({ ...base, merchantName: "A$&B" }, locale).html;
    assert.ok(html.includes("<strong>A$&amp;B</strong>"), html);
  }
});
