import assert from "node:assert/strict";
import { test } from "node:test";

import { createTranslator } from "use-intl/core";

import enBooking from "../../../messages/en/booking.json";
import { formatDuration as formatServiceDuration } from "@/lib/format";

import { bookingDuration, ID_BOOKING_T, type BookingT } from "./booking-text";
import { formatDuration } from "./court";
import { paymentLabel } from "./payment-mode";
import { partyRangeLabel } from "./reservation";
import { nearestSlotText } from "./schedule";
import { voucherSummary } from "./voucher";

const EN = createTranslator({ locale: "en", messages: { booking: enBooking }, namespace: "booking" }) as unknown as BookingT;

test("bookingDuration id sama dengan formatDuration lama", () => {
  for (const minutes of [15, 45, 60, 90, 120, 135]) {
    assert.equal(bookingDuration(minutes), formatServiceDuration(minutes));
  }
  assert.equal(bookingDuration(90, EN), "1 hr 30 min");
});

test("spasi di ujung teks katalog ikut terbawa (teks sr-only)", () => {
  assert.equal(ID_BOOKING_T("service.normalPrice"), "harga normal ");
});

test("label lib dalam English lewat penerjemah en; Rupiah dan angka tetap", () => {
  const service = { payment_mode: "DEPOSIT", deposit_type: "PERCENT", deposit_value: 30 } as never;
  const settings = { allow_pay_on_site: true, auto_confirm_on_site: true };
  assert.equal(paymentLabel(service, settings, EN), "30% deposit upfront");
  assert.equal(partyRangeLabel({ party_min: 2, party_max: 4 }, EN), "For 2 to 4 people");
  assert.equal(partyRangeLabel({ party_min: 1, party_max: 1 }, EN), "For 1 person");
  assert.equal(formatDuration(90, EN), "1.5 hours");
  assert.equal(formatDuration(90), "1,5 jam");
  assert.equal(
    voucherSummary({ kind: "PERCENT", value: 20, max_discount: 100000, min_spend: null }, EN),
    "20% off, up to Rp100.000",
  );
  assert.equal(nearestSlotText({ dateISO: "2026-11-21", label: "10:00" }, "2026-11-16", EN, "en"), "Sat 10:00");
});
