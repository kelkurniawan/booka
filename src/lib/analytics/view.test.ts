import assert from "node:assert/strict";
import { test } from "node:test";
import type { summarizeFunnel } from "./funnel";
import type { Overview } from "./types";
import {
  cancelRows,
  channelRows,
  funnelRows,
  heatGrid,
  heatLevel,
  insightCancel,
  insightNoShow,
  insightUtil,
  kpiRows,
  leadRows,
  noShowRows,
  utilRows,
} from "./view";

const totals = {
  revenue: 1_000_000, revenue_bookings: 900_000, paid_bookings: 40, paid_orders: 0,
  created: 50, confirmed: 40, marked: 30, no_show: 3, cancelled: 5, returning: 12,
};
const overview = (cur: Partial<typeof totals> = {}, prev: Partial<typeof totals> = {}): Overview => ({
  current: { ...totals, ...cur, owed: 250_000, owed_count: 4 },
  previous: { ...totals, ...prev, owed: null, owed_count: null },
  spark: { revenue: [1, 2], confirmed: [3], no_show: [0], cancelled: [1] },
});

type Funnel = ReturnType<typeof summarizeFunnel>;
const funnel = (counts: number[]): Funnel => ({
  steps: (["views", "service_views", "checkouts", "booked", "paid"] as const).map((key, i) => ({
    key, count: counts[i], rateFromPrev: null,
  })),
  worstStep: null,
  channels: [],
});

test("kpiRows: enam kartu urutan papan", () => {
  const rows = kpiRows(overview({ revenue: 1_120_000 }, { revenue: 1_000_000 }));
  assert.deepEqual(rows.map((r) => r.label), [
    "Uang masuk", "Belum tertagih", "Booking terkonfirmasi", "Tidak datang", "Batal", "Pelanggan kembali",
  ]);
  assert.deepEqual(rows.map((r) => r.id), ["revenue", "owed", "confirmed", "no_show", "cancelled", "returning"]);
  assert.equal(rows[0].trend?.text, "naik 12%");
  assert.equal(rows[0].note, "dari 40 booking dibayar");
  assert.equal(kpiRows(overview({ paid_orders: 5 }, {}))[0].note, "dari 40 booking dan 5 pesanan meja");
  assert.equal(rows[3].value, "10%");
  assert.equal(rows[3].note, "dari 30 yang ditandai");
  assert.equal(rows[5].value, "30%");
});

test("kpiRows: penyebut < 10 menampilkan Data belum cukup", () => {
  const rows = kpiRows(overview({ marked: 4, no_show: 1, created: 6, cancelled: 1, confirmed: 5 }));
  assert.equal(rows[3].value, "Data belum cukup");
  assert.equal(rows[3].trend?.text, "Data belum cukup");
  assert.equal(rows[4].value, "Data belum cukup");
  assert.equal(rows[5].value, "Data belum cukup");
});

test("kpiRows: periode sebelumnya kecil juga Data belum cukup, bukan tetap", () => {
  const rows = kpiRows(overview({}, { paid_bookings: 0, revenue: 0 }));
  assert.equal(rows[0].trend?.text, "Data belum cukup");
});

test("kpiRows: dari 0 ke N bukan tetap", () => {
  const rows = kpiRows(overview({ confirmed: 30, created: 40 }, { confirmed: 0, created: 40, revenue: 0 }));
  assert.equal(rows[2].trend?.text, "Data belum cukup");
  assert.equal(rows[0].trend?.text, "Data belum cukup");
});

test("kpiRows: restoran tanpa booking, tren uang masuk dari pesanan meja", () => {
  const rows = kpiRows(overview(
    { paid_bookings: 0, paid_orders: 40, revenue: 1_200_000 },
    { paid_bookings: 0, paid_orders: 30, revenue: 1_000_000 },
  ));
  assert.equal(rows[0].trend?.text, "naik 20%");
  const few = kpiRows(overview({ paid_bookings: 2, paid_orders: 3 }, { paid_bookings: 1, paid_orders: 4 }));
  assert.equal(few[0].trend?.text, "Data belum cukup");
});

test("kpiRows: tanpa banding atau tanpa angka sebelumnya tidak ada perubahan", () => {
  const off = kpiRows(overview(), false);
  assert.ok(off.every((r) => r.trend === null || r.trend.text === "perbandingan mati"));
  assert.equal(off[0].trend?.text, "perbandingan mati");
  // Belum tertagih tidak punya angka sebelumnya: jangan tampilkan "tetap".
  assert.equal(kpiRows(overview())[1].trend, null);
});

test("funnelRows: langkah naik dijepit 0", () => {
  const v = funnelRows(funnel([100, 40, 50, 30, 20]));
  assert.equal(v.rows[2].dropN, 0);
  assert.equal(v.rows[2].drop, "0 (0%)");
  assert.ok(v.rows.every((r) => Number.isFinite(r.width)));
});

test("funnelRows: langkah terburuk dan kalimat saran", () => {
  const v = funnelRows(funnel([1240, 610, 302, 171, 142]));
  assert.equal(v.worst, "service_views");
  assert.equal(v.rows[1].worst, true);
  assert.equal(v.rows[1].drop, "-630 (50,8%)");
  assert.match(v.insight ?? "", /^Paling banyak berhenti di "Memilih layanan": 50,8% tidak lanjut\./);
  const w = funnelRows(funnel([100, 90, 80, 20, 18]));
  assert.equal(w.worst, "booked");
  assert.match(w.insight ?? "", /"Booking dibuat"/);
});

test("funnelRows: tanpa kunjungan tidak ada saran; sampel kecil tanpa persen", () => {
  assert.equal(funnelRows(funnel([0, 0, 0, 0, 0])).insight, null);
  const v = funnelRows(funnel([8, 3, 2, 1, 1]));
  assert.equal(v.rows[1].drop, "-5");
  assert.equal(v.insight, null);
});

test("heatLevel", () => {
  assert.equal(heatLevel(0, 0), 0);
  assert.equal(heatLevel(5, 0), 0);
  assert.equal(heatLevel(0, 10), 0);
  assert.equal(heatLevel(1, 10), 1);
  assert.equal(heatLevel(5, 10), 2);
  assert.equal(heatLevel(10, 10), 4);
});

test("heatGrid: tujuh hari, jam dari rentang, label aria", () => {
  const g = heatGrid({ heat: [{ dow: 6, hour: 9, n: 14 }], hours: { start: 8, end: 21 } });
  assert.equal(g.days.length, 7);
  assert.deepEqual(g.hours, [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  const sab = g.days[5];
  assert.equal(sab.cells[1].aria, "Sabtu jam 9.00: 14 booking");
  assert.equal(sab.cells[1].level, 4);
  assert.equal(g.parts[5].cells[0].n, 14);
});

test("utilRows: jam buka 0 memberi teks kosong, bukan NaN; lebih dari 100% dijepit", () => {
  const groups = utilRows({
    services: [],
    staff: [
      { id: "a", name: "Sekar", booked_min: 600, available_min: 0 },
      { id: "b", name: "Ayu", booked_min: 900, available_min: 600 },
    ],
    courts: null,
    tables: null,
  });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "Staf terisi");
  const [a, b] = groups[0].rows;
  assert.equal(a.pct, "");
  assert.equal(a.ratio, 0);
  assert.equal(b.pct, "100%");
  assert.equal(b.ratio, 1);
  assert.equal(b.detail, "15 dari 10 jam");
  assert.ok(!JSON.stringify(groups).includes("NaN"));
});

test("cancelRows, noShowRows, leadRows dan saran", () => {
  const loss = {
    cancels: [
      { category: "CUSTOMER" as const, n: 3 },
      { category: "PAYMENT_EXPIRED" as const, n: 9 },
    ],
    no_show_by_dow: [1, 2, 3, 4, 5, 6, 7].map((dow) => ({ dow, marked: dow === 6 ? 20 : 10, no_show: dow === 6 ? 5 : 1 })),
  };
  assert.deepEqual(cancelRows(loss).rows.map((r) => r.n), [9, 3]);
  assert.equal(cancelRows(loss).total, 12);
  assert.match(insightCancel(loss) ?? "", /^DP yang tidak dibayar tepat waktu paling sering/);
  const ns = noShowRows(loss);
  assert.equal(ns[5].pct, "25%");
  assert.equal(ns[5].worst, true);
  assert.equal(insightNoShow(loss), "Sabtu paling sering kosong. Minta DP untuk slot Sabtu.");
  const lead = leadRows({ lead: [
    { bucket: "SAME_DAY", n: 0 }, { bucket: "D1_2", n: 0 }, { bucket: "D3_7", n: 0 }, { bucket: "GT_7", n: 0 },
  ] });
  assert.equal(lead[0].label, "Hari yang sama");
  assert.equal(lead[0].pct, "Data belum cukup");
});

test("insightUtil memakai baris paling kosong", () => {
  const g = utilRows({ services: [], staff: null, tables: null, courts: [
    { id: "1", name: "Lapangan 1", booked_min: 710, available_min: 1000 },
    { id: "2", name: "Lapangan 3", booked_min: 330, available_min: 1000 },
  ] });
  assert.equal(g[0].title, "Lapangan terisi");
  assert.equal(insightUtil(g[0]), "Lapangan 3 masih punya banyak jam kosong (terisi 33%).");
});

test("channelRows menggabungkan uang masuk per label kanal", () => {
  const rows = channelRows(
    [{ channel: "Bio Instagram", views: 520, booked: 71, paid: 59, conversion: 59 / 520, revenue: 1 }],
    [{ channel: "ig_bio", revenue: 500 }, { channel: "instagram", revenue: 200 }, { channel: "LANGSUNG", revenue: 50 }],
  );
  assert.equal(rows[0].revenue, 700);
  assert.equal(rows[0].cr, "11,3%");
  assert.equal(rows[1].name, "Langsung atau lainnya");
  assert.equal(rows[1].visits, 0);
});
