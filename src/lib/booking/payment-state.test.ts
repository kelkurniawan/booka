import assert from "node:assert/strict";
import { test } from "node:test";

import { formatRupiah } from "../format";
import { PAYMENT_GROUP_LABEL, paymentGroupOrFilter, paymentState } from "./payment-state";

const T = "2026-11-20T03:00:00Z";
const cases = [
  ["PAID", 100000, 0, null, "LUNAS", "Lunas", 100000, 0],
  ["PAID", 100000, 50000, null, "DP", `DP ${formatRupiah(100000)}, sisa ${formatRupiah(50000)}`, 100000, 50000],
  ["PAID", 100000, 50000, T, "LUNAS", "Lunas", 150000, 0],
  ["CONFIRMED", 0, 90000, null, "BELUM_BAYAR", "Belum bayar, di tempat", 0, 90000],
  ["CONFIRMED", 0, 0, null, "LUNAS", "Tanpa biaya", 0, 0],
  ["CONFIRMED", 0, 90000, T, "LUNAS", "Lunas", 90000, 0],
  ["PENDING", 50000, 20000, null, "BELUM_BAYAR", "Belum bayar, menunggu QRIS", 0, 70000],
  ["REQUESTED", 0, 0, null, "PERMINTAAN", "Permintaan", 0, 0],
  ["REQUESTED", 50000, 20000, null, "PERMINTAAN", "Permintaan", 0, 70000],
] as const;

for (const [status, now, onSite, at, group, label, paid, rest] of cases) {
  test(`paymentState ${status} ${now}/${onSite}/${at ? "lunas" : "belum"}`, () => {
    assert.deepEqual(
      paymentState({ status, amountDueNow: now, amountDueOnSite: onSite, paidOnSiteAt: at }),
      { group, label, paid, rest },
    );
  });
}

test("paymentState CANCELLED null", () => {
  assert.equal(paymentState({ status: "CANCELLED", amountDueNow: 1, amountDueOnSite: 0, paidOnSiteAt: null }), null);
});

test("label kelompok", () => {
  assert.deepEqual(PAYMENT_GROUP_LABEL, { LUNAS: "Lunas", DP: "DP", BELUM_BAYAR: "Belum bayar", PERMINTAAN: "Permintaan" });
});

test("paymentGroupOrFilter", () => {
  assert.equal(paymentGroupOrFilter("LUNAS"),
    "and(status.in.(PAID,CONFIRMED),amount_due_on_site.eq.0),and(status.in.(PAID,CONFIRMED),paid_on_site_at.not.is.null)");
  assert.equal(paymentGroupOrFilter("DP"), "and(status.eq.PAID,amount_due_on_site.gt.0,paid_on_site_at.is.null)");
  assert.equal(paymentGroupOrFilter("BELUM_BAYAR"),
    "and(status.eq.CONFIRMED,amount_due_on_site.gt.0,paid_on_site_at.is.null),status.eq.PENDING");
  assert.equal(paymentGroupOrFilter("PERMINTAAN"), "status.eq.REQUESTED");
});

test("paymentBadgeLabel: DP memuat jumlah, kelompok lain nama kelompok", async () => {
  const { paymentBadgeLabel } = await import("./payment-state");
  const { formatRupiah } = await import("../format");
  assert.equal(paymentBadgeLabel({ group: "DP", label: "x", paid: 200000 }), `DP ${formatRupiah(200000)}`);
  assert.equal(paymentBadgeLabel({ group: "LUNAS", label: "Tanpa biaya", paid: 0 }), "Tanpa biaya");
  assert.equal(paymentBadgeLabel({ group: "BELUM_BAYAR", label: "Belum bayar, di tempat", paid: 0 }), "Belum bayar");
  assert.equal(paymentBadgeLabel({ group: "PERMINTAAN", label: "Permintaan", paid: 0 }), "Permintaan");
});
