import assert from "node:assert/strict";
import { test } from "node:test";

import { bookingCode } from "@/lib/booking/customer-manage";

import {
  buildScheduleGrid,
  countsText,
  fitHours,
  gridHours,
  peakMatcher,
  scheduleListItems,
  holdsSlot,
  shiftDateISO,
  type ScheduleBooking,
} from "./schedule-grid";

// Jakarta = UTC+7: 16.30 WIB = 09:30Z.
const wib = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 10, 21, h - 7, m)).toISOString();
};

const courts = [
  { id: "c1", name: "Lapangan 1", note: "Indoor" },
  { id: "c2", name: "Lapangan 2", note: "Indoor" },
  { id: "c3", name: "Lapangan 3", note: "Outdoor" },
];

const NOW = Date.parse("2026-11-21T00:00:00Z");

const bk = (over: Partial<ScheduleBooking> & Pick<ScheduleBooking, "id">, s: string, e: string): ScheduleBooking => ({
  courtId: null,
  tableId: null,
  staffId: null,
  expiresAt: null,
  customerName: "Dimas",
  serviceName: "Sewa lapangan",
  startISO: wib(s),
  endISO: wib(e),
  status: "CONFIRMED",
  amountDueNow: 0,
  amountDueOnSite: 0,
  paidOnSiteAt: null,
  ...over,
});

const grid = (bookings: ScheduleBooking[], over: Partial<Parameters<typeof buildScheduleGrid>[0]> = {}) =>
  buildScheduleGrid({ columns: courts, bookings, columnOf: (b) => b.courtId, startHour: 7, endHour: 22, rowMinutes: 30, nowMs: NOW, ...over });

test("blok 16.30 sampai 18.00 pada unit 30 mengisi 3 baris di kolom benar", () => {
  const g = grid([bk({ id: "b1", courtId: "c2" }, "16:30", "18:00")]);
  assert.equal(g.columns[1].blocks.length, 1);
  assert.equal(g.columns[0].blocks.length, 0);
  const b = g.columns[1].blocks[0];
  // (16.30 - 07.00) / 30 menit = baris ke-19.
  assert.equal(b.rowStart, 19);
  assert.equal(b.rowSpan, 3);
  assert.equal(b.bookingId, "b1");
});

test("unit 60: blok 16.00 sampai 18.00 mengisi 2 baris", () => {
  const g = grid([bk({ id: "b1", courtId: "c1" }, "16:00", "18:00")], { rowMinutes: 60 });
  assert.deepEqual([g.columns[0].blocks[0].rowStart, g.columns[0].blocks[0].rowSpan], [9, 2]);
  assert.equal(g.hours.length, 15);
});

test("dua booking jam sama di lapangan berbeda berada di kolom berbeda", () => {
  const g = grid([bk({ id: "a", courtId: "c1" }, "17:00", "18:00"), bk({ id: "b", courtId: "c3" }, "17:00", "18:00")]);
  assert.deepEqual(g.columns.map((c) => c.blocks.map((b) => b.bookingId)), [["a"], [], ["b"]]);
});

test("booking CANCELLED tidak muncul dan tidak dihitung", () => {
  const g = grid([bk({ id: "x", courtId: "c1", status: "CANCELLED" }, "10:00", "11:00")]);
  assert.equal(g.columns[0].blocks.length, 0);
  assert.deepEqual(g.counts, { total: 0, lunas: 0, dp: 0, belum: 0, permintaan: 0 });
});

test("booking tanpa kolom atau dengan kolom tak dikenal masuk kolom Lainnya di akhir", () => {
  const g = grid([bk({ id: "x", courtId: "zzz" }, "10:00", "11:00"), bk({ id: "y" }, "12:00", "13:00")]);
  assert.equal(g.counts.total, 2);
  const last = g.columns[g.columns.length - 1];
  assert.deepEqual(last.column, { id: "__lainnya", name: "Lainnya", note: "" });
  assert.deepEqual(last.blocks.map((b) => b.bookingId), ["x", "y"]);
});

test("kolom Lainnya untuk booking tanpa staf; tidak muncul bila kosong", () => {
  const staff = [
    { id: "s1", name: "Dewi", note: "Senior stylist" },
    { id: "s2", name: "Sari", note: "Stylist" },
  ];
  const byStaff = (bookings: ScheduleBooking[]) => grid(bookings, { columns: staff, columnOf: (b) => b.staffId });
  const withOrphan = byStaff([bk({ id: "a", staffId: "s1" }, "10:00", "11:00"), bk({ id: "b" }, "11:00", "12:00")]);
  assert.deepEqual(withOrphan.columns.map((c) => c.column.name), ["Dewi", "Sari", "Lainnya"]);
  assert.deepEqual(withOrphan.columns[2].blocks.map((b) => b.bookingId), ["b"]);
  assert.deepEqual(byStaff([bk({ id: "a", staffId: "s1" }, "10:00", "11:00")]).columns.map((c) => c.column.name), ["Dewi", "Sari"]);
});

test("PENDING kedaluwarsa tidak digambar dan tidak dihitung", () => {
  const g = grid([
    bk({ id: "old", courtId: "c1", status: "PENDING", amountDueNow: 50000, expiresAt: "2026-11-20T23:00:00Z" }, "10:00", "11:00"),
    bk({ id: "live", courtId: "c1", status: "PENDING", amountDueNow: 50000, expiresAt: "2026-11-21T01:00:00Z" }, "12:00", "13:00"),
  ]);
  assert.deepEqual(g.columns[0].blocks.map((b) => b.bookingId), ["live"]);
  assert.equal(g.counts.belum, 1);
});

test("paymentFilter DP hanya menyisakan blok DP, ringkasan tetap menghitung semua", () => {
  const g = grid(
    [
      bk({ id: "lunas", courtId: "c1", status: "PAID", amountDueNow: 100000 }, "08:00", "09:00"),
      bk({ id: "dp", courtId: "c1", status: "PAID", amountDueNow: 50000, amountDueOnSite: 50000 }, "10:00", "11:00"),
      bk({ id: "belum", courtId: "c2", status: "CONFIRMED", amountDueOnSite: 90000 }, "10:00", "11:00"),
      bk({ id: "minta", courtId: "c3", status: "REQUESTED" }, "10:00", "11:00"),
    ],
    { paymentFilter: "DP" },
  );
  assert.deepEqual(g.columns.flatMap((c) => c.blocks.map((b) => b.bookingId)), ["dp"]);
  assert.deepEqual(g.counts, { total: 4, lunas: 1, dp: 1, belum: 1, permintaan: 1 });
});

test("blok membawa jam mulai untuk daftar HP", () => {
  const g = grid([bk({ id: "x", courtId: "c1" }, "16:30", "18:00")]);
  assert.equal(g.columns[0].blocks[0].start, "16.30");
  assert.equal(g.columns[0].blocks[0].startMs, Date.parse(wib("16:30")));
});

test("rentang jam dipotong ke batas grid; di luar grid dibuang", () => {
  const g = grid(
    [bk({ id: "early", courtId: "c1" }, "06:00", "08:00"), bk({ id: "out", courtId: "c1" }, "22:00", "23:00")],
    { startHour: 7, endHour: 22 },
  );
  assert.deepEqual(g.columns[0].blocks.map((b) => [b.bookingId, b.rowStart, b.rowSpan]), [["early", 0, 2]]);
});

test("hitungan ringkasan memakai empat kelompok status bayar", () => {
  const owes = { amountDueOnSite: 100000 };
  const g = grid([
    bk({ id: "1", courtId: "c1", status: "PAID", amountDueNow: 100000 }, "07:00", "09:00"),
    bk({ id: "2", courtId: "c1", status: "PAID", amountDueNow: 50000, ...owes }, "16:00", "18:00"),
    bk({ id: "3", courtId: "c1", status: "CONFIRMED", ...owes }, "19:00", "21:00"),
    bk({ id: "4", courtId: "c2", status: "PAID", amountDueNow: 100000 }, "08:00", "09:30"),
    bk({ id: "5", courtId: "c2", status: "PENDING", amountDueNow: 100000 }, "16:30", "18:00"),
    bk({ id: "6", courtId: "c2", status: "PAID", amountDueNow: 100000 }, "18:00", "19:00"),
    bk({ id: "7", courtId: "c3", status: "REQUESTED" }, "10:00", "11:00"),
    bk({ id: "8", courtId: "c3", status: "PAID", amountDueNow: 50000, ...owes }, "17:00", "19:00"),
  ]);
  assert.deepEqual(g.counts, { total: 8, lunas: 3, dp: 2, belum: 2, permintaan: 1 });
  assert.equal(countsText(g.counts), "8 booking: 3 lunas, 2 DP, 2 belum bayar, 1 permintaan");
});

test("countsText tanpa booking", () => {
  assert.equal(countsText({ total: 0, lunas: 0, dp: 0, belum: 0, permintaan: 0 }), "Belum ada booking di tanggal ini");
});

test("label jam dan jam ramai", () => {
  const g = grid([], { peak: (m) => m >= 17 * 60 });
  assert.deepEqual(g.hours.slice(0, 3).map((h) => h.label), ["07.00", "07.30", "08.00"]);
  assert.equal(g.hours[0].peak, false);
  assert.equal(g.hours[20].label, "17.00");
  assert.equal(g.hours[20].peak, true);
  assert.equal(g.hours[19].peak, false);
});

test("kolom membawa nama dan catatan lapangan", () => {
  const g = grid([]);
  assert.deepEqual(g.columns.map((c) => [c.column.name, c.column.note]), [["Lapangan 1", "Indoor"], ["Lapangan 2", "Indoor"], ["Lapangan 3", "Outdoor"]]);
});

test("blok CONFIRMED dengan sisa belum dibayar masuk BELUM_BAYAR, bukan gaya lunas", () => {
  const g = grid([
    bk({ id: "a", courtId: "c1", status: "CONFIRMED", amountDueOnSite: 90000 }, "10:00", "11:00"),
    bk({ id: "b", courtId: "c1", status: "CONFIRMED", amountDueOnSite: 90000, paidOnSiteAt: "2026-11-21T04:00:00Z" }, "12:00", "13:00"),
    bk({ id: "c", courtId: "c1", status: "PAID", amountDueNow: 50000, amountDueOnSite: 50000 }, "14:00", "15:00"),
    bk({ id: "d", courtId: "c1", status: "REQUESTED" }, "16:00", "17:00"),
  ]);
  const by = Object.fromEntries(g.columns[0].blocks.map((b) => [b.bookingId, b]));
  assert.equal(by.a.group, "BELUM_BAYAR");
  assert.equal(by.a.payLabel, "Belum bayar, di tempat");
  assert.equal(by.b.group, "LUNAS");
  assert.equal(by.c.group, "DP");
  assert.equal(by.d.group, "PERMINTAAN");
});

test("blok membawa kode booking", () => {
  const id = "7f3a21aa-0000-4000-8000-000000000001";
  const g = grid([bk({ id, courtId: "c1" }, "10:00", "11:00")]);
  assert.equal(g.columns[0].blocks[0].code, bookingCode(id));
  assert.equal(g.columns[0].blocks[0].code, "BK-7F3A21");
});

test("blok membawa nama layanan", () => {
  const g = grid([bk({ id: "x", courtId: "c1", serviceName: "Sewa padel" }, "10:00", "11:00")]);
  assert.equal(g.columns[0].blocks[0].service, "Sewa padel");
});

test("aria blok memuat nama, lapangan, jam, kode, dan status bayar", () => {
  const g = grid([bk({ id: "7f3a21aa-0000-4000-8000-000000000001", courtId: "c1", status: "CONFIRMED", amountDueOnSite: 1000 }, "16:00", "18:00")]);
  assert.equal(g.columns[0].blocks[0].aria, "Dimas, Lapangan 1, 16.00 sampai 18.00, BK-7F3A21, Belum bayar, di tempat");
  assert.equal(g.columns[0].blocks[0].time, "16.00 sampai 18.00");
});

test("holdsSlot: PENDING dan REQUESTED kedaluwarsa tidak menahan jam", () => {
  const now = Date.parse("2026-11-21T03:00:00Z");
  assert.equal(holdsSlot({ status: "PENDING", expiresAt: "2026-11-21T02:00:00Z" }, now), false);
  assert.equal(holdsSlot({ status: "PENDING", expiresAt: "2026-11-21T04:00:00Z" }, now), true);
  assert.equal(holdsSlot({ status: "REQUESTED", expiresAt: "2026-11-21T02:00:00Z" }, now), false);
  assert.equal(holdsSlot({ status: "PAID", expiresAt: "2026-11-21T02:00:00Z" }, now), true);
  assert.equal(holdsSlot({ status: "CANCELLED", expiresAt: "2026-11-21T09:00:00Z" }, now), false);
});

test("shiftDateISO maju dan mundur lintas bulan", () => {
  assert.equal(shiftDateISO("2026-11-30", 1), "2026-12-01");
  assert.equal(shiftDateISO("2026-03-01", -1), "2026-02-28");
});

test("gridHours: jam buka dibulatkan ke jam penuh; hari tutup memakai bawaan", () => {
  assert.deepEqual(gridHours([{ start_time: "07:30:00", end_time: "21:15:00" }]), { startHour: 7, endHour: 22 });
  assert.deepEqual(gridHours([{ start_time: "08:00:00", end_time: "12:00:00" }, { start_time: "14:00:00", end_time: "23:00:00" }]), { startHour: 8, endHour: 23 });
  assert.deepEqual(gridHours([]), { startHour: 7, endHour: 22 });
  assert.equal(gridHours([{ start_time: "06:00:00", end_time: "24:00:00" }]).endHour, 24);
});

test("peakMatcher: batas akhir eksklusif", () => {
  const peak = peakMatcher([{ start: "17:00", end: "22:00" }]);
  assert.equal(peak(17 * 60), true);
  assert.equal(peak(16 * 60 + 59), false);
  assert.equal(peak(22 * 60), false);
  assert.equal(peakMatcher([])(18 * 60), false);
});

test("booking 23.00 sampai tengah malam tetap tergambar dan dihitung", () => {
  const g = grid([bk({ id: "late", courtId: "c1", status: "PAID" }, "23:00", "24:00")], { startHour: 7, endHour: 24 });
  assert.equal(g.counts.total, 1);
  const b = g.columns[0].blocks[0];
  assert.deepEqual([b.rowStart, b.rowSpan], [32, 2]);
  assert.equal(b.time, "23.00 sampai 24.00");
});

test("kolom Lainnya tidak digambar bila filter bayar menyembunyikan semua isinya", () => {
  const g = grid(
    [bk({ id: "dp", courtId: "c1", status: "PAID", amountDueNow: 1, amountDueOnSite: 1 }, "10:00", "11:00"), bk({ id: "x" }, "12:00", "13:00")],
    { paymentFilter: "DP" },
  );
  assert.deepEqual(g.columns.map((c) => c.column.id), ["c1", "c2", "c3"]);
  assert.equal(g.counts.total, 2);
});

test("fitHours: jam buka jadi dasar, dilebarkan ke booking yang menahan jam", () => {
  const base = { startHour: 9, endHour: 20 };
  assert.deepEqual(fitHours(base, [], NOW), base);
  assert.deepEqual(fitHours(base, [bk({ id: "a" }, "10:00", "11:00")], NOW), base);
  assert.deepEqual(fitHours(base, [bk({ id: "a" }, "07:30", "08:00"), bk({ id: "b" }, "20:30", "22:15")], NOW), { startHour: 7, endHour: 23 });
  assert.deepEqual(fitHours(base, [bk({ id: "late" }, "23:00", "24:00")], NOW), { startHour: 9, endHour: 24 });
  const gone = [
    bk({ id: "c", status: "CANCELLED" }, "06:00", "07:00"),
    bk({ id: "e", status: "PENDING", expiresAt: "2026-11-20T00:00:00Z" }, "22:00", "23:00"),
  ];
  assert.deepEqual(fitHours(base, gone, NOW), base);
});

test("booking di luar jam buka tergambar dan terhitung setelah fitHours", () => {
  const bookings = [bk({ id: "pagi", courtId: "c1", status: "PAID", amountDueNow: 1 }, "06:00", "07:00")];
  const g = grid(bookings, fitHours({ startHour: 9, endHour: 20 }, bookings, NOW));
  assert.equal(g.counts.total, 1);
  assert.deepEqual(g.columns[0].blocks.map((b) => [b.bookingId, b.rowStart]), [["pagi", 0]]);
});

test("scheduleListItems: urut jam lintas kolom; id kolom basi jatuh ke Semua", () => {
  const g = grid([bk({ id: "b", courtId: "c2" }, "12:00", "13:00"), bk({ id: "a", courtId: "c1" }, "09:00", "10:00")]);
  assert.deepEqual(scheduleListItems(g, null).items.map((i) => [i.bookingId, i.columnName]), [["a", "Lapangan 1"], ["b", "Lapangan 2"]]);
  assert.deepEqual(scheduleListItems(g, "c2"), { activeId: "c2", items: [{ ...g.columns[1].blocks[0], columnName: "Lapangan 2" }] });
  const stale = scheduleListItems(g, "2026-11-23");
  assert.equal(stale.activeId, null);
  assert.equal(stale.items.length, 2);
});
