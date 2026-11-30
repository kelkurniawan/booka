import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { AGENDA_ROWS, NOW_MS, REQUEST_ROW, UNPAID_ROW } from "../_today/fixtures";
import type { BookingListItem } from "./booking-state";
import { BookingsTable } from "./bookings-table";

const meta = {
  title: "Dashboard/Booking/Tabel",
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const TODAY = "2026-11-15";
const hrefFor = (id: string) => `/dashboard/bookings?b=${id}`;
const nextDay = (r: BookingListItem, i: number): BookingListItem => ({
  ...r,
  id: `n-${i}`,
  start_datetime: "2026-11-16T03:00:00Z",
  end_datetime: "2026-11-16T04:00:00Z",
});

export const AkanDatangDuaHari: Story = {
  render: () => (
    <BookingsTable
      rows={[...AGENDA_ROWS.slice(0, 2), ...AGENDA_ROWS.slice(0, 2).map(nextDay)]}
      nowMs={NOW_MS}
      todayISO={TODAY}
      selectedId={AGENDA_ROWS[1].id}
      hrefFor={hrefFor}
    />
  ),
};
export const PerluTindakan: Story = {
  render: () => (
    <BookingsTable rows={[REQUEST_ROW, UNPAID_ROW]} nowMs={NOW_MS} todayISO={TODAY} selectedId={null} hrefFor={hrefFor} />
  ),
};
export const Hp390: Story = {
  globals: { viewport: { value: "hp", isRotated: false } },
  render: () => (
    <BookingsTable rows={AGENDA_ROWS.slice(0, 3)} nowMs={NOW_MS} todayISO={TODAY} selectedId={null} hrefFor={hrefFor} />
  ),
};

const base = AGENDA_ROWS[0];
const at = (i: number) => ({ start_datetime: `2026-11-15T0${i}:00:00Z`, end_datetime: `2026-11-15T0${i + 1}:00:00Z` });
const LUNAS: BookingListItem = { ...base, id: "7f3a21aa-0000-4000-8000-000000000001", status: "PAID", amount_due_now: 100000, amount_due_on_site: 0, paid_on_site_at: null, ...at(1) };
const DP: BookingListItem = { ...base, id: "a1b2c3aa-0000-4000-8000-000000000002", status: "PAID", amount_due_now: 50000, amount_due_on_site: 50000, paid_on_site_at: null, ...at(2) };
const BELUM_BAYAR: BookingListItem = { ...base, id: "c4d5e6aa-0000-4000-8000-000000000003", status: "CONFIRMED", amount_due_now: 0, amount_due_on_site: 90000, paid_on_site_at: null, ...at(3) };
const PENDING_QRIS: BookingListItem = { ...base, id: "d7e8f9aa-0000-4000-8000-000000000004", status: "PENDING", amount_due_now: 100000, amount_due_on_site: 0, expires_at: "2026-11-15T04:10:00Z", ...at(4) };
const PERMINTAAN: BookingListItem = { ...REQUEST_ROW, id: "e0f1a2aa-0000-4000-8000-000000000005", status: "REQUESTED", ...at(5) };

export const EmpatKelompokBayar: Story = {
  render: () => (
    <BookingsTable
      rows={[LUNAS, DP, BELUM_BAYAR, PENDING_QRIS, PERMINTAAN]}
      nowMs={NOW_MS}
      todayISO={TODAY}
      selectedId={DP.id}
      hrefFor={hrefFor}
    />
  ),
};
export const EmpatKelompokBayarHp390: Story = {
  globals: { viewport: { value: "hp", isRotated: false } },
  render: () => (
    <BookingsTable rows={[LUNAS, DP, BELUM_BAYAR, PERMINTAAN]} nowMs={NOW_MS} todayISO={TODAY} selectedId={null} hrefFor={hrefFor} />
  ),
};
