import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { VisitorLocale } from "@/i18n/locales";
import { formatRupiah } from "@/lib/format";
import { customerLocale } from "./dispatch";
import type { ReminderOffset } from "./reminder-plan";
import {
  customerApprovedWhatsapp,
  customerConfirmedWhatsapp,
  customerPaidWhatsapp,
  customerRejectedWhatsapp,
  customerReminderEmail,
  customerReminderPush,
  customerReminderWhatsapp,
  type BookingMessageData,
} from "./templates";

/** Keluaran templat pelanggan id sebelum katalog customerNotify, direkam dari templat lama. */
const golden = JSON.parse(readFileSync(new URL("./customer-id-golden.json", import.meta.url), "utf8")) as {
  variants: Record<string, BookingMessageData>;
  out: Record<string, Record<string, unknown>>;
};

function render(d: BookingMessageData, locale?: VisitorLocale) {
  const offsets: [string, ReminderOffset][] = [
    ["DayBefore", "DAY_BEFORE"],
    ["SameDay", "SAME_DAY"],
  ];
  const out: Record<string, unknown> = {
    paidWa: customerPaidWhatsapp(d, locale),
    confirmedWa: customerConfirmedWhatsapp(d, locale),
    approvedWa: customerApprovedWhatsapp(d, locale),
    rejectedWa: customerRejectedWhatsapp(d, locale),
  };
  for (const [name, offset] of offsets) out[`reminderWa${name}`] = customerReminderWhatsapp(d, offset, locale);
  for (const [name, offset] of offsets) out[`reminderEmail${name}`] = customerReminderEmail(d, offset, locale);
  for (const [name, offset] of offsets) out[`reminderPush${name}`] = customerReminderPush(d, offset, locale);
  return out;
}

test("pelanggan id (bawaan dan eksplisit) identik dengan templat lama", () => {
  for (const [name, d] of Object.entries(golden.variants)) {
    assert.deepEqual(render(d), golden.out[name], name);
    assert.deepEqual(render(d, "id"), golden.out[name], name);
  }
});

const INDONESIAN =
  /\b(Halo|pembayaran|untuk|sudah|Jadwal|Bayar|Detail|Pertanyaan|Hubungi|permintaan|disetujui|Batas|lewat|mohon|maaf|belum|pengingat|Pengingat|besok|Besok|hari ini|Hari ini|Perlu|Lihat|orang|Meja|Staf|Sisa|terkonfirmasi|di)\b/;
const PROPER = /Studio Mawar|Makeup Wisuda|Rina|Dewi|Dekat jendela|D5|Lapangan 2/g;

test("pelanggan en: tanpa kata Indonesia; Rp, WIB, tautan, dan nama tetap", () => {
  for (const [name, d] of Object.entries(golden.variants)) {
    const out = render(d, "en");
    const texts = Object.values(out).flatMap((v) =>
      typeof v === "string"
        ? [v]
        : Object.entries(v as Record<string, unknown>)
            .filter(([k]) => k !== "attachments" && k !== "url" && k !== "tag")
            .map(([, x]) => String(x).replace(/<[^>]*>/g, "")),
    );
    for (const text of texts) {
      assert.doesNotMatch(text.replace(PROPER, ""), INDONESIAN, `${name}: ${text}`);
      assert.doesNotMatch(text, /customerNotify\.|notify\./);
    }
  }
  const full = golden.variants.full;
  const wa = customerConfirmedWhatsapp(full, "en");
  assert.match(wa, /^Hi Rina, your booking for \*Makeup Wisuda\* at \*Studio Mawar\* is confirmed\./);
  assert.ok(wa.includes(formatRupiah(50000)) && wa.includes("17:30 WIB") && wa.includes(full.statusUrl));
  assert.match(customerPaidWhatsapp(full, "en"), /deposit/);
  assert.match(customerApprovedWhatsapp(full, "en"), /4 guests, Table D5/);
  const email = customerReminderEmail(full, "DAY_BEFORE", "en");
  assert.match(email.subject, /tomorrow/i);
  assert.match(Buffer.from(email.attachments![0].content, "base64").toString("utf8"), /Makeup Wisuda at Studio Mawar/);
  const push = customerReminderPush(full, "SAME_DAY", "en");
  assert.equal(push.title, "Reminder: Makeup Wisuda");
  assert.equal(push.body, "Today, 17:30 WIB at Studio Mawar.");
  assert.equal(push.url, "/pesanan/abc");
});

test("bahasa pelanggan dari bookings.locale: en dipakai, null atau lainnya jatuh ke id", () => {
  assert.equal(customerLocale({ locale: "en" }), "en");
  assert.equal(customerLocale({ locale: "id" }), "id");
  assert.equal(customerLocale({ locale: null }), "id");
  assert.equal(customerLocale({ locale: "zh" as never }), "id");
});
