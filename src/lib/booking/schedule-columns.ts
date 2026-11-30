// Aturan murni halaman Jadwal: kolom mana yang dipakai, rentang minggu, dan jam baris.
import { MONTHS_ID_SHORT, WEEKDAYS_ID } from "../format";
import type { TableMode } from "../../types/database";

export type ColumnMode = "court" | "table" | "staff" | "day";

/** Urutan spek: lapangan, meja, staf, lalu satu kolom per hari. */
export function pickColumnMode(i: { hasCourtService: boolean; tableMode: TableMode; activeStaffCount: number }): ColumnMode {
  if (i.hasCourtService) return "court";
  if (i.tableMode === "TABLE") return "table";
  if (i.activeStaffCount > 1) return "staff";
  return "day";
}

export const COLUMN_HINT: Record<ColumnMode, string> = {
  court: "Kolom per lapangan.",
  table: "Kolom per meja, karena reservasi Anda memakai mode per meja.",
  staff: "Kolom per staf, karena layanan Anda memakai staf.",
  day: "Usaha Anda tidak membagi jadwal per staf, jadi satu minggu tampil sekaligus.",
};

const DAY_MS = 86_400_000;
// Tengah hari UTC sebagai kalkulator kalender, bebas zona waktu proses.
const calendar = (dateISO: string) => new Date(Date.parse(`${dateISO}T12:00:00Z`));

/** Tujuh tanggal Senin sampai Minggu dari minggu yang memuat `dateISO`. */
export function weekDays(dateISO: string): string[] {
  const d = calendar(dateISO);
  const monday = d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS;
  return Array.from({ length: 7 }, (_, i) => new Date(monday + i * DAY_MS).toISOString().slice(0, 10));
}

/** Kolom tampilan per hari: "Senin", "23 Nov". */
export function dayColumn(dateISO: string): { id: string; name: string; note: string } {
  const d = calendar(dateISO);
  return { id: dateISO, name: WEEKDAYS_ID[d.getUTCDay()], note: `${d.getUTCDate()} ${MONTHS_ID_SHORT[d.getUTCMonth()]}` };
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Jam baris dari jam buka (dibulatkan keluar ke jam penuh); tanpa jam buka 08.00 sampai 21.00. */
export function hourWindow(windows: { start_time: string; end_time: string }[]): { startHour: number; endHour: number } {
  if (windows.length === 0) return { startHour: 8, endHour: 21 };
  return {
    startHour: Math.floor(Math.min(...windows.map((w) => toMin(w.start_time))) / 60),
    endHour: Math.min(24, Math.ceil(Math.max(...windows.map((w) => toMin(w.end_time))) / 60)),
  };
}
