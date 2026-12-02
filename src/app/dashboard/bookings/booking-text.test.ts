import assert from "node:assert/strict";
import { test } from "node:test";

import { REQUEST_EXPIRY_REASON } from "@/lib/booking/payment-mode";

import { EXPIRY_CANCEL_REASON, MERCHANT_CANCEL_REASON } from "./booking-state";
import { type BookingsT, cancelEntryText, channelText, paymentBadgeText } from "./booking-text";

// t() palsu: mengembalikan kunci (dan argumennya) supaya terlihat teks Indonesia tidak ikut bocor.
const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key}:${JSON.stringify(values)}` : key) as unknown as BookingsT;

test("alasan batal buatan sistem memakai kunci katalog, bukan teks Indonesia tersimpan", () => {
  assert.equal(cancelEntryText(t, MERCHANT_CANCEL_REASON), "timeline.cancelledByMerchant");
  assert.equal(cancelEntryText(t, EXPIRY_CANCEL_REASON), "timeline.cancelledExpired");
  assert.equal(cancelEntryText(t, REQUEST_EXPIRY_REASON), "timeline.cancelledRequestExpired");
});

test("alasan ketikan pelanggan tampil apa adanya; tanpa alasan hanya 'Dibatalkan'", () => {
  assert.equal(cancelEntryText(t, "Ada urusan mendadak"), 'timeline.cancelledWithReason:{"reason":"Ada urusan mendadak"}');
  assert.equal(cancelEntryText(t, null), "timeline.cancelled");
});

test("label kanal asal dipetakan ke kunci katalog", () => {
  assert.equal(channelText(t, "Iklan TikTok"), "channel.tiktokAds");
  assert.equal(channelText(t, "Langsung atau lainnya"), "channel.direct");
});

test("badge Lunas: tanpa biaya hanya bila tagihan online 0 dan belum ada uang masuk", () => {
  assert.equal(paymentBadgeText(t, { group: "LUNAS", paid: 0 }, 0), "pay.free");
  assert.equal(paymentBadgeText(t, { group: "LUNAS", paid: 50_000 }, 0), "pay.LUNAS");
  assert.equal(paymentBadgeText(t, { group: "LUNAS", paid: 0 }, 50_000), "pay.LUNAS");
});
