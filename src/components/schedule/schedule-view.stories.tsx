import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { buildScheduleGrid, type ScheduleBooking, type ScheduleColumn } from "@/app/dashboard/lapangan/schedule-grid";
import { COLUMN_HINT, dayColumn, weekDays, type ColumnMode } from "@/lib/booking/schedule-columns";
import { jakartaDateISO } from "@/lib/booking/slots";

import { ScheduleList } from "./schedule-list";
import { ScheduleLegend, ScheduleView } from "./schedule-view";

const meta = {
  title: "Dashboard/Jadwal",
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const NOW_MS = Date.parse("2026-11-21T00:00:00Z");
// Jam dinding WIB pada tanggal tertentu.
const wib = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+07:00`).toISOString();

type Pay = "LUNAS" | "DP" | "DI_TEMPAT" | "QRIS" | "MINTA";
const PAY: Record<Pay, Pick<ScheduleBooking, "status" | "amountDueNow" | "amountDueOnSite">> = {
  LUNAS: { status: "PAID", amountDueNow: 180000, amountDueOnSite: 0 },
  DP: { status: "PAID", amountDueNow: 200000, amountDueOnSite: 450000 },
  DI_TEMPAT: { status: "CONFIRMED", amountDueNow: 0, amountDueOnSite: 90000 },
  QRIS: { status: "PENDING", amountDueNow: 450000, amountDueOnSite: 0 },
  MINTA: { status: "REQUESTED", amountDueNow: 0, amountDueOnSite: 0 },
};

let seq = 0;
const bk = (col: Partial<Pick<ScheduleBooking, "courtId" | "tableId" | "staffId">>, date: string, s: string, e: string, name: string, service: string, pay: Pay): ScheduleBooking => {
  seq += 1;
  return {
    id: `${(0x7f3a00 + seq * 4099).toString(16).padStart(6, "0")}aa-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    courtId: null,
    tableId: null,
    staffId: null,
    ...col,
    expiresAt: pay === "QRIS" ? "2026-11-21T01:00:00Z" : null,
    customerName: name,
    serviceName: service,
    startISO: wib(date, s),
    endISO: wib(date, e),
    paidOnSiteAt: null,
    ...PAY[pay],
  };
};

const DAY = "2026-11-21";
const STAFF: ScheduleColumn[] = [
  { id: "s1", name: "Dewi", note: "Senior stylist" },
  { id: "s2", name: "Sari", note: "Stylist" },
  { id: "s3", name: "Maya", note: "Nail artist" },
];
const TABLES: ScheduleColumn[] = [
  { id: "t1", name: "Meja 1", note: "2 kursi" },
  { id: "t2", name: "Meja 2", note: "4 kursi" },
  { id: "t3", name: "Meja 3", note: "6 kursi" },
  { id: "t4", name: "Teras", note: "4 kursi" },
];
const COURTS: ScheduleColumn[] = [
  { id: "c1", name: "Lapangan 1", note: "Indoor" },
  { id: "c2", name: "Lapangan 2", note: "Outdoor" },
];
const WEEK = weekDays(DAY);

const SAMPLE: Record<ColumnMode, { columns: ScheduleColumn[]; bookings: ScheduleBooking[]; columnOf: (b: ScheduleBooking) => string | null; start: number; end: number }> = {
  staff: {
    columns: STAFF,
    columnOf: (b) => b.staffId,
    start: 9,
    end: 20,
    bookings: [
      bk({ staffId: "s1" }, DAY, "10:00", "11:30", "Rina", "Potong dan cuci", "LUNAS"),
      bk({ staffId: "s1" }, DAY, "13:00", "15:00", "Ayu", "Smoothing", "DP"),
      bk({ staffId: "s2" }, DAY, "09:30", "10:30", "Lina", "Blow dry", "DI_TEMPAT"),
      bk({ staffId: "s2" }, DAY, "14:00", "16:00", "Pelanggan online", "Hair color", "QRIS"),
      bk({ staffId: "s3" }, DAY, "11:00", "12:30", "Nadia", "Gel polish", "LUNAS"),
      bk({ staffId: "s3" }, DAY, "17:00", "18:00", "Tari", "Nail art", "MINTA"),
      bk({}, DAY, "15:00", "16:00", "Bu Hana", "Creambath", "DI_TEMPAT"),
    ],
  },
  table: {
    columns: TABLES,
    columnOf: (b) => b.tableId,
    start: 11,
    end: 22,
    bookings: [
      bk({ tableId: "t1" }, DAY, "12:00", "13:30", "Budi, 2 tamu", "Makan siang", "DI_TEMPAT"),
      bk({ tableId: "t2" }, DAY, "12:30", "14:00", "Kevin, 2 tamu", "Makan siang", "MINTA"),
      bk({ tableId: "t2" }, DAY, "18:00", "20:00", "Keluarga Hadi, 4 tamu", "Makan malam", "DP"),
      bk({ tableId: "t3" }, DAY, "19:00", "21:00", "Arisan Bu Rini, 6 tamu", "Paket arisan", "LUNAS"),
      bk({ tableId: "t4" }, DAY, "18:30", "20:00", "Sinta, 3 tamu", "Makan malam", "QRIS"),
    ],
  },
  court: {
    columns: COURTS,
    columnOf: (b) => b.courtId,
    start: 7,
    end: 22,
    bookings: [
      bk({ courtId: "c1" }, DAY, "07:00", "09:00", "Dimas", "Sewa padel", "LUNAS"),
      bk({ courtId: "c1" }, DAY, "16:30", "18:00", "Raka", "Sewa padel", "DP"),
      bk({ courtId: "c2" }, DAY, "19:00", "21:00", "Tim Garuda", "Sewa futsal", "DI_TEMPAT"),
    ],
  },
  day: {
    columns: WEEK.map(dayColumn),
    columnOf: (b) => jakartaDateISO(new Date(b.startISO)),
    start: 9,
    end: 18,
    bookings: [
      bk({}, WEEK[0], "10:00", "11:00", "Rani", "Konsultasi gizi", "LUNAS"),
      bk({}, WEEK[1], "09:00", "10:00", "Dodi", "Konsultasi gizi", "DI_TEMPAT"),
      bk({}, WEEK[2], "13:00", "14:00", "Pelanggan online", "Konsultasi gizi", "QRIS"),
      bk({}, WEEK[3], "11:00", "12:00", "Wulan", "Program diet", "DP"),
      bk({}, WEEK[4], "15:00", "16:00", "Agus", "Konsultasi gizi", "MINTA"),
      bk({}, WEEK[5], "10:00", "12:00", "Mega", "Paket keluarga", "LUNAS"),
    ],
  },
};

const gridFor = (mode: ColumnMode) => {
  const s = SAMPLE[mode];
  return buildScheduleGrid({ columns: s.columns, bookings: s.bookings, columnOf: s.columnOf, startHour: s.start, endHour: s.end, rowMinutes: 30, nowMs: NOW_MS });
};

const HREF = "/dashboard/jadwal?view=hari&date=2026-11-21";

function Desktop({ mode }: { mode: ColumnMode }) {
  const grid = gridFor(mode);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground text-sm">{COLUMN_HINT[mode]}</p>
      <ScheduleLegend />
      <ScheduleView grid={grid} rowMinutes={30} hrefBase={HREF} addHref={() => "/dashboard/bookings/baru"} selectedId={grid.columns[0].blocks[0]?.bookingId ?? null} />
    </div>
  );
}

export const KolomPerStaf: Story = { render: () => <Desktop mode="staff" /> };
export const KolomPerMeja: Story = { render: () => <Desktop mode="table" /> };
export const KolomPerLapangan: Story = { render: () => <Desktop mode="court" /> };
export const KolomPerHari: Story = { render: () => <Desktop mode="day" /> };

export const HpDaftar: Story = {
  globals: { viewport: { value: "hp", isRotated: false } },
  render: () => <ScheduleList grid={gridFor("staff")} hrefBase={HREF} selectedId={null} />,
};
