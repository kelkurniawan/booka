// Logika murni jadwal lapangan harian (papan L3 dan L4). Tanpa JSX supaya bisa diuji.
import { bookingCode } from "@/lib/booking/customer-manage";
import { type PaymentGroup, paymentState } from "@/lib/booking/payment-state";
import type { BookingStatus } from "@/types/database";

export type ScheduleBooking = {
  id: string;
  courtId: string;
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

export function buildScheduleGrid(params: {
  courts: { id: string; name: string; note: string }[];
  bookings: ScheduleBooking[];
  startHour: number;
  endHour: number;
  rowMinutes: 30 | 60;
  /** Menit sejak 00:00 yang termasuk jam ramai (opsional). */
  peak?: (minuteOfDay: number) => boolean;
}) {
  const { courts, bookings, startHour, endHour, rowMinutes, peak } = params;
  const gridStart = startHour * 60;
  const gridEnd = endHour * 60;

  const hours: { label: string; time: string; peak: boolean }[] = [];
  for (let m = gridStart; m < gridEnd; m += rowMinutes) {
    hours.push({ label: fmt(m), time: fmtColon(m), peak: peak?.(m) ?? false });
  }

  const counts: ScheduleCounts = { total: 0, lunas: 0, dp: 0, belum: 0, permintaan: 0 };
  const columns = courts.map((court) => {
    const blocks: ScheduleBlock[] = [];
    for (const b of bookings) {
      if (b.courtId !== court.id) continue;
      const pay = paymentState(b);
      if (!pay) continue;
      const startMin = jakartaMinutes(b.startISO);
      // Akhir dihitung dari awal hari booking, jadi booking sampai tengah malam berakhir di 1440, bukan 0.
      const endMin = startMin + Math.round((Date.parse(b.endISO) - Date.parse(b.startISO)) / 60_000);
      const s = Math.max(startMin, gridStart);
      const e = Math.min(endMin, gridEnd);
      if (e <= s) continue;
      const rowStart = Math.floor((s - gridStart) / rowMinutes);
      const rowSpan = Math.ceil((e - gridStart) / rowMinutes) - rowStart;
      const time = `${fmt(s)} sampai ${e === 1440 ? "24.00" : fmt(e)}`;
      blocks.push({
        bookingId: b.id,
        rowStart,
        rowSpan,
        code: bookingCode(b.id),
        group: pay.group,
        payLabel: pay.label,
        label: b.customerName,
        service: b.serviceName,
        time,
        aria: `${b.customerName}, ${court.name}, ${time}, ${bookingCode(b.id)}, ${pay.label}`,
      });
      counts.total += 1;
      counts[GROUP_COUNT_KEY[pay.group]] += 1;
    }
    blocks.sort((a, b) => a.rowStart - b.rowStart);
    return { court, blocks };
  });

  return { hours, columns, counts };
}

/** Kalimat ringkasan di bawah judul jadwal. */
export function countsText(c: ScheduleCounts): string {
  if (c.total === 0) return "Belum ada booking di tanggal ini";
  return `${c.total} booking: ${c.lunas} lunas, ${c.dp} DP, ${c.belum} belum bayar, ${c.permintaan} permintaan`;
}

export function shiftDateISO(dateISO: string, days: number): string {
  return new Date(Date.parse(`${dateISO}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Rentang jam grid dari jam buka hari itu (dibulatkan ke jam penuh); hari tutup jatuh ke bawaan 07 sampai 22. */
export function gridHours(windows: { start_time: string; end_time: string }[]): { startHour: number; endHour: number } {
  if (windows.length === 0) return { startHour: 7, endHour: 22 };
  return {
    startHour: Math.floor(Math.min(...windows.map((w) => toMin(w.start_time))) / 60),
    endHour: Math.min(24, Math.ceil(Math.max(...windows.map((w) => toMin(w.end_time))) / 60)),
  };
}

/** Penanda jam ramai: menit termasuk salah satu aturan hari itu. */
export function peakMatcher(rules: { start: string; end: string }[]): (minuteOfDay: number) => boolean {
  return (m) => rules.some((r) => toMin(r.start) <= m && m < toMin(r.end));
}
