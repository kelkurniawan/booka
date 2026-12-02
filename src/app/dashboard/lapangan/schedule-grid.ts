// Logika murni kisi jadwal (lapangan L3/L4 dan Jadwal J1). Tanpa JSX supaya bisa diuji.
import { bookingCode } from "@/lib/booking/customer-manage";
import { type PaymentGroup, paymentState } from "@/lib/booking/payment-state";
import { hourWindow } from "@/lib/booking/schedule-columns";
import { jakartaDateISO } from "@/lib/booking/slots";
import type { BookingStatus } from "@/types/database";

export type ScheduleBooking = {
  id: string;
  courtId: string | null;
  tableId: string | null;
  staffId: string | null;
  expiresAt: string | null;
  customerName: string;
  serviceName: string;
  startISO: string;
  endISO: string;
  status: BookingStatus;
  amountDueNow: number;
  amountDueOnSite: number;
  paidOnSiteAt: string | null;
};

/** PENDING dan REQUESTED yang lewat batas tidak lagi menahan jam (cron baru membatalkannya kemudian). */
export function holdsSlot(b: { status: BookingStatus; expiresAt: string | null }, nowMs: number): boolean {
  if (b.status === "CANCELLED") return false;
  if ((b.status === "PENDING" || b.status === "REQUESTED") && b.expiresAt && Date.parse(b.expiresAt) < nowMs) return false;
  return true;
}

export type ScheduleBlock = {
  bookingId: string;
  rowStart: number;
  rowSpan: number;
  /** Jam mulai yang tergambar ("16.30") dan instant mulai untuk urutan daftar HP. */
  start: string;
  startMs: number;
  code: string;
  group: PaymentGroup;
  payLabel: string;
  label: string;
  service: string;
  time: string;
  aria: string;
};

const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}.${String(m % 60).padStart(2, "0")}`;
const fmtColon = (m: number) => fmt(m).replace(".", ":");
// WIB tanpa DST: offset tetap +7.
const jakartaMinutes = (iso: string) => {
  const d = new Date(Date.parse(iso) + 7 * 3_600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

const GROUP_COUNT_KEY = { LUNAS: "lunas", DP: "dp", BELUM_BAYAR: "belum", PERMINTAAN: "permintaan" } as const;

export type ScheduleCounts = { total: number; lunas: number; dp: number; belum: number; permintaan: number };

export type ScheduleColumn = { id: string; name: string; note: string };

export const OTHER_COLUMN: ScheduleColumn = { id: "__lainnya", name: "Lainnya", note: "" };

/** Teks yang tampil di grid; bawaannya Indonesia, halaman berbahasa lain mengisi sendiri dari katalog. */
export type ScheduleGridLabels = {
  other: string;
  range: (start: string, end: string) => string;
  pay: (b: ScheduleBooking, pay: { group: PaymentGroup; label: string }) => string;
  aria: (p: { customer: string; column: string; time: string; code: string; pay: string }) => string;
  counts: { empty: string; summary: (c: ScheduleCounts) => string };
};

export const DEFAULT_GRID_LABELS: ScheduleGridLabels = {
  other: OTHER_COLUMN.name,
  range: (start, end) => `${start} sampai ${end}`,
  pay: (_b, pay) => pay.label,
  aria: (p) => `${p.customer}, ${p.column}, ${p.time}, ${p.code}, ${p.pay}`,
  counts: {
    empty: "Belum ada booking di tanggal ini",
    summary: (c) => `${c.total} booking: ${c.lunas} lunas, ${c.dp} DP, ${c.belum} belum bayar, ${c.permintaan} permintaan`,
  },
};

export function buildScheduleGrid(params: {
  columns: ScheduleColumn[];
  bookings: ScheduleBooking[];
  /** Id kolom booking; null atau id tak dikenal masuk kolom Lainnya. */
  columnOf: (b: ScheduleBooking) => string | null;
  startHour: number;
  endHour: number;
  rowMinutes: 30 | 60;
  /** Menit sejak 00:00 yang termasuk jam ramai (opsional). */
  peak?: (minuteOfDay: number) => boolean;
  /** Menyembunyikan blok kelompok lain; ringkasan tetap menghitung semua. */
  paymentFilter?: PaymentGroup | null;
  nowMs: number;
}, labels: ScheduleGridLabels = DEFAULT_GRID_LABELS) {
  const { columns, bookings, columnOf, startHour, endHour, rowMinutes, peak, paymentFilter, nowMs } = params;
  const gridStart = startHour * 60;
  const gridEnd = endHour * 60;

  const hours: { label: string; time: string; peak: boolean }[] = [];
  for (let m = gridStart; m < gridEnd; m += rowMinutes) {
    hours.push({ label: fmt(m), time: fmtColon(m), peak: peak?.(m) ?? false });
  }

  const counts: ScheduleCounts = { total: 0, lunas: 0, dp: 0, belum: 0, permintaan: 0 };
  const known = new Set(columns.map((c) => c.id));
  const byColumn = new Map<string, ScheduleBlock[]>([...columns, OTHER_COLUMN].map((c) => [c.id, []]));
  const other = { ...OTHER_COLUMN, name: labels.other };
  const nameOf = new Map([...columns, other].map((c) => [c.id, c.name]));
  let hasOther = false;
  for (const b of bookings) {
    if (!holdsSlot(b, nowMs)) continue;
    const pay = paymentState(b);
    if (!pay) continue;
    const startMin = jakartaMinutes(b.startISO);
    // Akhir dihitung dari awal hari booking, jadi booking sampai tengah malam berakhir di 1440, bukan 0.
    const endMin = startMin + Math.round((Date.parse(b.endISO) - Date.parse(b.startISO)) / 60_000);
    const s = Math.max(startMin, gridStart);
    const e = Math.min(endMin, gridEnd);
    if (e <= s) continue;
    counts.total += 1;
    counts[GROUP_COUNT_KEY[pay.group]] += 1;
    const raw = columnOf(b);
    const colId = raw !== null && known.has(raw) ? raw : OTHER_COLUMN.id;
    if (paymentFilter && pay.group !== paymentFilter) continue;
    // Lainnya hanya digambar bila ada blok yang terlihat di dalamnya.
    if (colId === OTHER_COLUMN.id) hasOther = true;
    const rowStart = Math.floor((s - gridStart) / rowMinutes);
    const rowSpan = Math.ceil((e - gridStart) / rowMinutes) - rowStart;
    const time = labels.range(fmt(s), e === 1440 ? "24.00" : fmt(e));
    const payText = labels.pay(b, pay);
    const code = bookingCode(b.id);
    byColumn.get(colId)!.push({
      bookingId: b.id,
      rowStart,
      rowSpan,
      start: fmt(s),
      startMs: Date.parse(b.startISO),
      code,
      group: pay.group,
      payLabel: payText,
      label: b.customerName,
      service: b.serviceName,
      time,
      aria: labels.aria({ customer: b.customerName, column: nameOf.get(colId) ?? "", time, code, pay: payText }),
    });
  }

  const shown = hasOther ? [...columns, other] : columns;
  return {
    hours,
    counts,
    columns: shown.map((column) => ({
      column,
      blocks: byColumn.get(column.id)!.sort((a, b) => a.rowStart - b.rowStart),
    })),
  };
}

export type ScheduleGrid = ReturnType<typeof buildScheduleGrid>;

/**
 * Jam grid dari jam buka, dilebarkan supaya booking yang menahan jam di luar
 * jam buka tetap tergambar dan terhitung.
 */
export function fitHours(
  base: { startHour: number; endHour: number },
  bookings: ScheduleBooking[],
  nowMs: number,
): { startHour: number; endHour: number } {
  let { startHour, endHour } = base;
  for (const b of bookings) {
    if (!holdsSlot(b, nowMs)) continue;
    const startMin = jakartaMinutes(b.startISO);
    const endMin = startMin + Math.round((Date.parse(b.endISO) - Date.parse(b.startISO)) / 60_000);
    startHour = Math.min(startHour, Math.floor(startMin / 60));
    endHour = Math.max(endHour, Math.min(24, Math.ceil(endMin / 60)));
  }
  return { startHour, endHour };
}

/** Isi daftar HP: blok urut jam lintas kolom; id kolom yang tak ada lagi (pindah tanggal) jatuh ke Semua. */
export function scheduleListItems(grid: ScheduleGrid, columnId: string | null) {
  const activeId = grid.columns.some(({ column }) => column.id === columnId) ? columnId : null;
  const items = grid.columns
    .filter(({ column }) => activeId === null || column.id === activeId)
    .flatMap(({ column, blocks }) => blocks.map((b) => ({ ...b, columnName: column.name })))
    .sort((a, b) => a.startMs - b.startMs);
  return { activeId, items };
}

/** Kalimat ringkasan di bawah judul jadwal. */
export function countsText(c: ScheduleCounts, labels: ScheduleGridLabels["counts"] = DEFAULT_GRID_LABELS.counts): string {
  return c.total === 0 ? labels.empty : labels.summary(c);
}

/** Tanggal `?date=` yang valid, atau hari ini. */
export function parseScheduleDate(raw: string | undefined, todayISO: string): string {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return todayISO;
  return jakartaDateISO(new Date(`${raw}T12:00:00+07:00`)) === raw ? raw : todayISO;
}

export function shiftDateISO(dateISO: string, days: number): string {
  return new Date(Date.parse(`${dateISO}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Rentang jam grid lapangan dari jam buka hari itu; hari tutup jatuh ke bawaan 07 sampai 22. */
export function gridHours(windows: { start_time: string; end_time: string }[]): { startHour: number; endHour: number } {
  return windows.length === 0 ? { startHour: 7, endHour: 22 } : hourWindow(windows);
}

/** Penanda jam ramai: menit termasuk salah satu aturan hari itu. */
export function peakMatcher(rules: { start: string; end: string }[]): (minuteOfDay: number) => boolean {
  return (m) => rules.some((r) => toMin(r.start) <= m && m < toMin(r.end));
}
