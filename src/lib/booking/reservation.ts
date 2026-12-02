import type { DiningTableShape, Service, TableMode } from "@/types/database";

import booking from "../../../messages/id/booking.json";

import { ID_BOOKING_T, type BookingT } from "./booking-text";

/** Jarak antar jam mulai layanan reservasi (menit). Keputusan 11 F8. */
export const SEAT_SLOT_STEP_MINUTES = 30;
/** Ukuran kanvas denah dalam sel; wajib sama dengan constraint dining_tables_grid. */
export const FLOOR_COLS = 24;
export const FLOOR_ROWS = 22;
export const TABLE_MIN_CELLS = 3;
export const TABLE_MAX_CELLS = 12;
export const MAX_CUSTOMER_NOTE = 300;

export type TableStatus = "FREE" | "TAKEN" | "TOO_SMALL" | "TOO_LARGE";

/** Label Indonesia; halaman pengunjung memakai `booking.reservation.status` lewat penerjemah. */
export const TABLE_STATUS_LABEL: Record<TableStatus, string> = booking.reservation.status;

/** Satu meja di pemilih pelanggan (respons GET /api/tables). */
export type PickerTable = {
  id: string;
  areaId: string;
  name: string;
  minSeats: number;
  maxSeats: number;
  shape: DiningTableShape;
  x: number;
  y: number;
  w: number;
  h: number;
  note: string | null;
  status: TableStatus;
};

export type TablePickerData = { areas: { id: string; name: string }[]; tables: PickerTable[] };

type GridBox = { grid_x: number; grid_y: number; grid_w: number; grid_h: number };

/** Layanan memakai kursi/meja bila mode restoran menyala dan lama duduk terisi (Keputusan 2). */
export function isSeatService(
  service: Pick<Service, "seat_duration_minutes">,
  tableMode: TableMode,
): boolean {
  return tableMode !== "NONE" && service.seat_duration_minutes !== null;
}

export function partyRangeLabel(
  service: Pick<Service, "party_min" | "party_max">,
  t: BookingT = ID_BOOKING_T,
): string | null {
  if (service.party_min === null || service.party_max === null) return null;
  return service.party_min === service.party_max
    ? t("reservation.partyExact", { count: service.party_max })
    : t("reservation.partyRange", { min: service.party_min, max: service.party_max });
}

export function seatRangeLabel(min: number, max: number, t: BookingT = ID_BOOKING_T): string {
  return min === max ? t("reservation.seatsExact", { count: max }) : t("reservation.seatsRange", { min, max });
}

export function remainingLabel(remaining: number | null, t: BookingT = ID_BOOKING_T): string | null {
  return remaining !== null && remaining >= 1 && remaining <= 3
    ? t("reservation.remaining", { count: remaining })
    : null;
}

export function holdSentence(minutes: number, t: BookingT = ID_BOOKING_T): string | null {
  return minutes > 0 ? t("reservation.hold", { minutes }) : null;
}

export function tableAriaLabel(
  table: { name: string; min_seats: number; max_seats: number; note: string | null },
  status: TableStatus,
  selected: boolean,
  t: BookingT = ID_BOOKING_T,
): string {
  const parts = [t("flow.tableName", { name: table.name }), seatRangeLabel(table.min_seats, table.max_seats, t)];
  if (table.note) parts.push(table.note);
  parts.push(
    selected && status === "FREE" ? t("reservation.selected") : t(`reservation.status.${status}`).toLowerCase(),
  );
  return parts.join(", ");
}

const KEY_DELTA: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Geser satu sel dengan tombol panah; null bila tombol lain. Tidak pernah keluar kanvas. */
export function moveTableByKey<T extends GridBox>(table: T, key: string): T | null {
  const delta = KEY_DELTA[key];
  if (!delta) return null;
  const grid_x = Math.min(Math.max(table.grid_x + delta[0], 0), FLOOR_COLS - table.grid_w);
  const grid_y = Math.min(Math.max(table.grid_y + delta[1], 0), FLOOR_ROWS - table.grid_h);
  return { ...table, grid_x, grid_y };
}

/** Langkah alur reservasi yang dibuka lagi setelah POST /api/bookings gagal dengan `code` ini. */
export function bookingErrorStep(code: string | undefined): "meja" | "jadwal" | null {
  if (code === "BK061") return "meja";
  if (code === "BK060" || code === "23P01" || code === "P0006") return "jadwal";
  return null;
}

/** Teks kecil di daftar booking: "4 orang, Meja D5". Null bila bukan reservasi. */
export function seatText(b: { party_size: number | null; table_label: string | null }): string | null {
  if (b.party_size === null) return null;
  return b.table_label ? `${b.party_size} orang, Meja ${b.table_label}` : `${b.party_size} orang`;
}
