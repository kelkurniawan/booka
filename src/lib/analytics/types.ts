// Kontrak JSON RPC analytics_* (angka sebagai number). Cermin tipe di src/types/database.ts,
// kecuali total periode dipisah: owed hanya ada pada periode ini.
import type { CancelCategory } from "./cancel";

type Totals = {
  revenue: number;
  revenue_bookings: number;
  paid_bookings: number;
  /** Pesanan meja lunas dalam rentang; 0 saat saringan layanan aktif. */
  paid_orders: number;
  created: number;
  confirmed: number;
  marked: number;
  no_show: number;
  cancelled: number;
  returning: number;
};
export type CurrentTotals = Totals & { owed: number; owed_count: number };
export type PreviousTotals = Totals & { owed: null; owed_count: null };

export type Overview = {
  current: CurrentTotals;
  previous: PreviousTotals;
  spark: { revenue: number[]; confirmed: number[]; no_show: number[]; cancelled: number[] };
};

export type Revenue = {
  buckets: { start: string; online: number; deposit: number; on_site: number; orders: number; previous: number }[];
  methods: { gateway: number; cash: number; qris_cashier: number; transfer: number; other: number };
  owed: number;
  owed_count: number;
  dp_held: number;
};

export type Loss = {
  cancels: { category: CancelCategory; n: number }[];
  no_show_by_dow: { dow: number; marked: number; no_show: number }[];
};

export type Timing = {
  heat: { dow: number; hour: number; n: number }[];
  hours: { start: number; end: number };
  lead: { bucket: "SAME_DAY" | "D1_2" | "D3_7" | "GT_7"; n: number }[];
  customers: { start: string; new: number; returning: number }[];
};

type Utilization = { id: string; name: string; booked_min: number; available_min: number };
export type Resources = {
  services: { service_id: string | null; name: string; revenue: number; confirmed: number }[];
  staff: Utilization[] | null;
  courts: Utilization[] | null;
  tables: { id: string; label: string; booked_min: number; available_min: number }[] | null;
};

export type Channels = {
  revenue_by_channel: { channel: string; revenue: number }[];
  links: { link_id: string; label: string; clicks: number }[];
  vouchers: { voucher_id: string; code: string; used: number; discount: number; revenue: number; new_customers: number }[];
};

export type Orders = {
  revenue: number;
  count: number;
  tax: number;
  top_items: { name: string; qty: number }[];
} | null;

export type Notifications = { channel: "EMAIL" | "WHATSAPP" | "PUSH"; sent: number; failed: number }[];

export type Section<T> =
  | { ok: true; data: T }
  | { ok: false; code: "ANALYTICS_RANGE_INVALID" | "ANALYTICS_LOAD_FAILED"; message: string };
