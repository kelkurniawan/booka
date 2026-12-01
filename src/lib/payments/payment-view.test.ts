import assert from "node:assert/strict";
import { test } from "node:test";

import { activePayment, inPaymentGrace, toPaymentDisplay, type PaymentRow } from "./payment-view";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

const row = (over: Partial<PaymentRow>): PaymentRow => ({
  id: "p1",
  method: "qris",
  status: "PENDING",
  display: { kind: "qr", qrString: "000201" },
  expires_at: iso(10 * 60_000),
  amount: 100000,
  created_at: iso(-60_000),
  ...over,
});

test("activePayment: memilih baris PENDING terbaru yang belum kedaluwarsa", () => {
  const view = activePayment(
    [row({ id: "lama", created_at: iso(-120_000) }), row({ id: "baru", method: "va_bca", display: { kind: "va", bank: "BCA", number: "123" } })],
    "PENDING",
    NOW,
  );
  assert.equal(view?.paymentId, "baru");
  assert.equal(view?.method, "va_bca");
  assert.equal(view?.status, "PENDING");
});

test("activePayment: mengabaikan kedaluwarsa, SUPERSEDED, dan status lain", () => {
  const rows = [
    row({ id: "a", expires_at: iso(-1000) }),
    row({ id: "b", status: "SUPERSEDED" }),
    row({ id: "c", status: "CREATING" }),
    row({ id: "d", status: "PAID" }),
  ];
  assert.equal(activePayment(rows, "PENDING", NOW), null);
});

test("activePayment: booking bukan PENDING tidak punya kode aktif", () => {
  for (const s of ["CANCELLED", "PAID", "CONFIRMED", "REQUESTED"] as const) {
    assert.equal(activePayment([row({})], s, NOW), null);
  }
});

test("activePayment: baris lama berisi qrString saja dipetakan ke QR", () => {
  const view = activePayment([row({ display: { qrString: "abc" } })], "PENDING", NOW);
  assert.deepEqual(view?.display, { kind: "qr", qrString: "abc" });
});

test("activePayment: baris tanpa tampilan atau metode tak dikenal dilewati", () => {
  assert.equal(activePayment([row({ display: null })], "PENDING", NOW), null);
  assert.equal(activePayment([row({ method: "bitcoin" })], "PENDING", NOW), null);
});

test("toPaymentDisplay: tanpa kind dan tanpa qrString null", () => {
  assert.equal(toPaymentDisplay({ foo: 1 }), null);
  assert.equal(toPaymentDisplay(null), null);
});

test("inPaymentGrace: PENDING lewat expires_at dengan baris PENDING atau SUPERSEDED", () => {
  const expired = iso(-60_000);
  assert.equal(inPaymentGrace([row({})], "PENDING", expired, NOW), true);
  assert.equal(inPaymentGrace([row({ status: "SUPERSEDED" })], "PENDING", expired, NOW), true);
});

test("inPaymentGrace: bukan masa tenggang bila belum lewat, lewat 5 menit, tanpa baris, atau bukan PENDING", () => {
  assert.equal(inPaymentGrace([row({})], "PENDING", iso(60_000), NOW), false);
  assert.equal(inPaymentGrace([row({})], "PENDING", iso(-5 * 60_000 - 1), NOW), false);
  assert.equal(inPaymentGrace([row({ status: "FAILED" })], "PENDING", iso(-60_000), NOW), false);
  assert.equal(inPaymentGrace([], "PENDING", iso(-60_000), NOW), false);
  assert.equal(inPaymentGrace([row({})], "REQUESTED", iso(-60_000), NOW), false);
});
