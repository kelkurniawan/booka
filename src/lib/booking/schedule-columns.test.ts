import assert from "node:assert/strict";
import { test } from "node:test";

import { COLUMN_HINT, dayColumn, hourWindow, pickColumnMode, weekDays } from "./schedule-columns";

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
