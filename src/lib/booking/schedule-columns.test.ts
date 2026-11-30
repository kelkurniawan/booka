import assert from "node:assert/strict";
import { test } from "node:test";

import { COLUMN_HINT, dayColumn, hourWindow, pickColumnMode, scheduleColumns, weekDays, type ColumnMode } from "./schedule-columns";

test("pickColumnMode: lapangan, lalu meja, lalu staf, lalu hari", () => {
  const cases: [Parameters<typeof pickColumnMode>[0], string][] = [
    [{ hasCourtService: true, tableMode: "TABLE", activeStaffCount: 3 }, "court"],
    [{ hasCourtService: false, tableMode: "TABLE", activeStaffCount: 3 }, "table"],
    [{ hasCourtService: false, tableMode: "AREA", activeStaffCount: 3 }, "staff"],
    [{ hasCourtService: false, tableMode: "AREA", activeStaffCount: 1 }, "day"],
    [{ hasCourtService: false, tableMode: "NONE", activeStaffCount: 0 }, "day"],
  ];
  for (const [input, want] of cases) assert.equal(pickColumnMode(input), want, JSON.stringify(input));
});

test("COLUMN_HINT memakai kalimat persis", () => {
  assert.deepEqual(COLUMN_HINT, {
    court: "Kolom per lapangan.",
    table: "Kolom per meja, karena reservasi Anda memakai mode per meja.",
    staff: "Kolom per staf, karena layanan Anda memakai staf.",
    day: "Usaha Anda tidak membagi jadwal per staf, jadi satu minggu tampil sekaligus.",
  });
});

test("weekDays: Senin sampai Minggu dari tanggal mana pun di minggu itu", () => {
  const week = weekDays("2026-11-26");
  assert.equal(week.length, 7);
  assert.equal(week[0], "2026-11-23");
  assert.equal(week[6], "2026-11-29");
  assert.deepEqual(weekDays("2026-11-29"), week);
  assert.deepEqual(weekDays("2026-11-23"), week);
  assert.equal(weekDays("2026-12-01")[0], "2026-11-30");
});

test("hourWindow: tanpa jam buka 8 sampai 21; selain itu dibulatkan keluar", () => {
  assert.deepEqual(hourWindow([]), { startHour: 8, endHour: 21 });
  assert.deepEqual(
    hourWindow([
      { start_time: "09:00:00", end_time: "17:30:00" },
      { start_time: "10:00:00", end_time: "20:00:00" },
    ]),
    { startHour: 9, endHour: 20 },
  );
  assert.deepEqual(hourWindow([{ start_time: "07:30:00", end_time: "21:15:00" }]), { startHour: 7, endHour: 22 });
  assert.equal(hourWindow([{ start_time: "06:00:00", end_time: "24:00:00" }]).endHour, 24);
});

test("dayColumn: id tanggal, nama hari, catatan tanggal singkat", () => {
  assert.deepEqual(dayColumn("2026-11-23"), { id: "2026-11-23", name: "Senin", note: "23 Nov" });
  assert.deepEqual(dayColumn("2026-11-29"), { id: "2026-11-29", name: "Minggu", note: "29 Nov" });
});

test("scheduleColumns: kolom dan columnOf per mode dan tampilan", () => {
  const sources = {
    courts: [
      { id: "c1", name: "Lapangan 1", environment: "INDOOR" as const, is_active: true },
      { id: "c2", name: "Lapangan 2", environment: "OUTDOOR" as const, is_active: false },
      { id: "c3", name: "Lapangan 3", environment: "OUTDOOR" as const, is_active: false },
    ],
    tables: [{ id: "t1", name: "Meja 1", max_seats: 4 }],
    staff: [
      { id: "s1", name: "Dewi", role: "Stylist", is_active: true },
      { id: "s2", name: "Sari", role: null, is_active: false },
      { id: "s3", name: "Maya", role: null, is_active: false },
    ],
  };
  // 23.30 WIB Selasa 24 Nov = 16.30Z: kolom hari memakai tanggal Jakarta, bukan UTC.
  const b = { courtId: "c2", tableId: "t1", staffId: "s2", startISO: "2026-11-24T16:30:00Z" };
  const cases: [ColumnMode, "hari" | "minggu", string[], string | null][] = [
    ["court", "hari", ["c1", "c2"], "c2"],
    ["table", "hari", ["t1"], "t1"],
    ["staff", "hari", ["s1", "s2"], "s2"],
    ["day", "hari", ["2026-11-26"], "2026-11-24"],
    ["day", "minggu", weekDays("2026-11-26"), "2026-11-24"],
    ["court", "minggu", weekDays("2026-11-26"), "2026-11-24"],
    ["staff", "minggu", weekDays("2026-11-26"), "2026-11-24"],
  ];
  for (const [mode, view, ids, col] of cases) {
    const r = scheduleColumns({ mode, view, dateISO: "2026-11-26", sources, bookings: [b] });
    assert.deepEqual(r.columns.map((c) => c.id), ids, `${mode}/${view}`);
    assert.equal(r.columnOf(b), col, `${mode}/${view}`);
  }
  const court = scheduleColumns({ mode: "court", view: "hari", dateISO: "2026-11-26", sources, bookings: [] });
  assert.deepEqual(court.columns, [{ id: "c1", name: "Lapangan 1", note: "Indoor" }]);
  const table = scheduleColumns({ mode: "table", view: "hari", dateISO: "2026-11-26", sources, bookings: [] });
  assert.deepEqual(table.columns, [{ id: "t1", name: "Meja 1", note: "4 kursi" }]);
  const staff = scheduleColumns({ mode: "staff", view: "hari", dateISO: "2026-11-26", sources, bookings: [] });
  assert.deepEqual(staff.columns, [{ id: "s1", name: "Dewi", note: "Stylist" }]);
});
