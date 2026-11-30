// Data contoh untuk story analitik (angka papan Main, salon dengan staf). Bukan untuk produksi.
import type { Decorator } from "@storybook/nextjs-vite";

import type { Channels, Loss, Notifications, Orders, Overview, Resources, Revenue, Timing } from "@/lib/analytics/types";
import type { FunnelSummary } from "@/lib/analytics/view";

const wave = (i: number, a: number, b: number) => 0.7 + 0.45 * Math.abs(Math.sin(i * a + b));

export const frame: Decorator = (Story) => (
  <div className="bg-background text-foreground max-w-2xl p-4">
    <Story />
  </div>
);

export const dark: Decorator = (Story) => (
  <div className="dark bg-background text-foreground max-w-2xl p-4">
    <Story />
  </div>
);

const T = { revenue: 18_450_000, revenue_bookings: 18_450_000, paid_bookings: 142, paid_orders: 0, created: 171, confirmed: 142, marked: 142, no_show: 9, cancelled: 19, returning: 54 };
export const overview: Overview = {
  current: { ...T, owed: 2_150_000, owed_count: 8 },
  previous: { ...T, revenue: 16_470_000, confirmed: 130, no_show: 11, cancelled: 15, returning: 43, owed: null, owed_count: null },
  spark: {
    revenue: Array.from({ length: 12 }, (_, i) => wave(i, 1.3, 0.2) * (10 + i)),
    confirmed: Array.from({ length: 12 }, (_, i) => wave(i, 1.1, 1.9) * (8 + i)),
    no_show: Array.from({ length: 12 }, (_, i) => wave(i, 0.9, 3.8)),
    cancelled: Array.from({ length: 12 }, (_, i) => wave(i, 1.7, 5.7)),
  },
};
export const overviewFew: Overview = {
  current: { revenue: 450_000, revenue_bookings: 450_000, paid_bookings: 3, paid_orders: 0, created: 4, confirmed: 3, marked: 1, no_show: 0, cancelled: 1, returning: 0, owed: 0, owed_count: 0 },
  previous: { revenue: 0, revenue_bookings: 0, paid_bookings: 0, paid_orders: 0, created: 0, confirmed: 0, marked: 0, no_show: 0, cancelled: 0, returning: 0, owed: null, owed_count: null },
  spark: { revenue: [0, 0, 150_000, 300_000], confirmed: [0, 1, 1, 1], no_show: [0, 0, 0, 0], cancelled: [0, 0, 1, 0] },
};

const day = (i: number) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);
const per = 18_450_000 / 30;
export const buckets: Revenue["buckets"] = Array.from({ length: 30 }, (_, i) => {
  const t = per * (wave(i, 1.7, 0.4) + (i % 7 === 5 ? 0.5 : 0));
  return {
    start: day(i),
    online: Math.round(t * 0.56),
    deposit: Math.round(t * 0.18),
    on_site: Math.round(t * 0.26),
    orders: 0,
    previous: Math.round(per * (0.62 + 0.4 * Math.abs(Math.sin(i * 1.3 + 1.1)))),
  };
});
export const bucketsOrders: Revenue["buckets"] = buckets.map((b, i) => ({ ...b, orders: Math.round(per * 0.3 * wave(i, 0.8, 2)) }));
export const bucketsFew: Revenue["buckets"] = buckets.map((b, i) => ({
  ...b, online: i === 21 ? 150_000 : i === 26 ? 300_000 : 0, deposit: 0, on_site: 0, previous: 0,
}));
export const bucketsEmpty: Revenue["buckets"] = buckets.map((b) => ({ ...b, online: 0, deposit: 0, on_site: 0, previous: 0 }));
export const bucketsYear: Revenue["buckets"] = Array.from({ length: 13 }, (_, i) => {
  const t = 18_450_000 * wave(i, 1.7, 0.4) * (i === 0 || i === 12 ? 0.3 : 1);
  return { start: new Date(Date.UTC(2025, 11 + i, 1)).toISOString().slice(0, 10), online: Math.round(t * 0.56), deposit: Math.round(t * 0.18), on_site: Math.round(t * 0.26), orders: 0, previous: Math.round(t * 0.85) };
});

export const revenue: Revenue = {
  buckets,
  methods: { gateway: 10_700_000, cash: 4_060_000, qris_cashier: 2_210_000, transfer: 1_480_000, other: 0 },
  owed: 2_150_000,
  owed_count: 8,
  dp_held: 1_340_000,
};
export const revenueEmpty: Revenue = { buckets: bucketsEmpty, methods: { gateway: 0, cash: 0, qris_cashier: 0, transfer: 0, other: 0 }, owed: 0, owed_count: 0, dp_held: 0 };

const steps = (c: number[]): FunnelSummary["steps"] =>
  (["views", "service_views", "checkouts", "booked", "paid"] as const).map((key, i) => ({ key, count: c[i], rateFromPrev: null }));
export const funnel: FunnelSummary = {
  steps: steps([1240, 610, 302, 171, 142]),
  worstStep: "service_views",
  channels: [
    { channel: "Bio Instagram", views: 520, booked: 71, paid: 59, conversion: 59 / 520, revenue: 0 },
    { channel: "Iklan TikTok", views: 410, booked: 52, paid: 41, conversion: 41 / 410, revenue: 0 },
    { channel: "Status WhatsApp", views: 180, booked: 31, paid: 28, conversion: 28 / 180, revenue: 0 },
    { channel: "Langsung atau lainnya", views: 130, booked: 17, paid: 14, conversion: 14 / 130, revenue: 0 },
  ],
};
export const funnelFew: FunnelSummary = { steps: steps([7, 4, 3, 4, 3]), worstStep: null, channels: [funnel.channels[0]] };
export const funnelEmpty: FunnelSummary = { steps: steps([0, 0, 0, 0, 0]), worstStep: null, channels: [] };

export const loss: Loss = {
  cancels: [
    { category: "PAYMENT_EXPIRED", n: 9 },
    { category: "CUSTOMER", n: 6 },
    { category: "MERCHANT", n: 3 },
    { category: "REQUEST_REJECTED", n: 1 },
  ],
  no_show_by_dow: [4, 5, 3, 6, 9, 12, 7].map((pct, i) => ({ dow: i + 1, marked: 25, no_show: Math.round((pct / 100) * 25) })),
};
export const lossFew: Loss = { cancels: [{ category: "CUSTOMER", n: 1 }], no_show_by_dow: [1, 2, 3, 4, 5, 6, 7].map((dow) => ({ dow, marked: dow === 6 ? 2 : 0, no_show: dow === 6 ? 1 : 0 })) };
export const lossEmpty: Loss = { cancels: [], no_show_by_dow: [1, 2, 3, 4, 5, 6, 7].map((dow) => ({ dow, marked: 0, no_show: 0 })) };

const heat: Timing["heat"] = [];
for (let dow = 1; dow <= 7; dow++)
  for (let hour = 8; hour <= 20; hour++) {
    const base = (dow >= 5 ? 1.6 : 1) * (Math.exp(-((hour - 10) ** 2) / 6) * 1.2 + Math.exp(-((hour - 16) ** 2) / 5)) * (dow === 7 ? 0.8 : 1);
    const n = Math.round(base * 7);
    if (n > 0) heat.push({ dow, hour, n });
  }
const weeks = (rows: [number, number][]) =>
  rows.map(([n, r], i) => ({ start: new Date(Date.UTC(2026, 9, 12 + i * 7)).toISOString().slice(0, 10), new: n, returning: r }));
export const timing: Timing = {
  heat,
  hours: { start: 8, end: 21 },
  lead: [
    { bucket: "SAME_DAY", n: 26 },
    { bucket: "D1_2", n: 48 },
    { bucket: "D3_7", n: 44 },
    { bucket: "GT_7", n: 24 },
  ],
  customers: weeks([[9, 5], [11, 6], [8, 7], [12, 6], [10, 9], [13, 8], [9, 10], [11, 11]]),
};
export const timingFew: Timing = {
  heat: [{ dow: 6, hour: 9, n: 2 }, { dow: 3, hour: 15, n: 1 }],
  hours: { start: 9, end: 18 },
  lead: [{ bucket: "SAME_DAY", n: 1 }, { bucket: "D1_2", n: 2 }, { bucket: "D3_7", n: 0 }, { bucket: "GT_7", n: 0 }],
  customers: weeks([[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [1, 0], [2, 0]]),
};
export const timingEmpty: Timing = {
  heat: [],
  hours: { start: 8, end: 21 },
  lead: timingFew.lead.map((l) => ({ ...l, n: 0 })),
  customers: weeks(Array.from({ length: 8 }, () => [0, 0] as [number, number])),
};

const svc = (id: string) => `00000000-0000-4000-8000-00000000000${id}`;
export const resources: Resources = {
  services: [
    { service_id: svc("1"), name: "Paket wisuda", revenue: 6_200_000, confirmed: 41 },
    { service_id: svc("2"), name: "Makeup pesta", revenue: 4_900_000, confirmed: 38 },
    { service_id: svc("3"), name: "Makeup akad nikah", revenue: 3_800_000, confirmed: 9 },
    { service_id: svc("4"), name: "Touch up", revenue: 1_600_000, confirmed: 44 },
    { service_id: svc("5"), name: "Konsultasi", revenue: 400_000, confirmed: 10 },
    { service_id: null, name: "Lainnya", revenue: 250_000, confirmed: 3 },
  ],
  staff: [
    { id: "s1", name: "Sekar", booked_min: 8_856, available_min: 10_800 },
    { id: "s2", name: "Dinda", booked_min: 6_912, available_min: 10_800 },
    { id: "s3", name: "Ayu", booked_min: 5_076, available_min: 10_800 },
  ],
  courts: null,
  tables: null,
};
export const resourcesMixed: Resources = {
  ...resources,
  // Lapangan 2 melewati jam buka (booking melewati akhir periode): bar dijepit 100%.
  courts: [
    { id: "c1", name: "Lapangan 1", booked_min: 7_668, available_min: 10_800 },
    { id: "c2", name: "Lapangan 2", booked_min: 11_400, available_min: 10_800 },
    { id: "c3", name: "Lapangan 3", booked_min: 600, available_min: 0 },
  ],
};
export const hrefFor = Object.fromEntries(resources.services.filter((s) => s.service_id).map((s) => [s.service_id!, `/dashboard/analitik?periode=30&layanan=${s.service_id}`]));
export const selectedService = svc("2");

export const channels: Channels = {
  revenue_by_channel: [
    { channel: "ig_bio", revenue: 7_900_000 },
    { channel: "tiktok_ads", revenue: 5_100_000 },
    { channel: "wa_status", revenue: 3_600_000 },
    { channel: "LANGSUNG", revenue: 1_850_000 },
  ],
  links: [
    { link_id: "l1", label: "WhatsApp", clicks: 212 },
    { link_id: "l2", label: "Katalog harga", clicks: 98 },
    { link_id: "l3", label: "Lokasi di Maps", clicks: 61 },
    { link_id: "l4", label: "Instagram", clicks: 40 },
  ],
  vouchers: [
    { voucher_id: "v1", code: "WISUDA10", used: 23, discount: 1_150_000, revenue: 9_800_000, new_customers: 15 },
    { voucher_id: "v2", code: "TEMANBARU", used: 11, discount: 550_000, revenue: 3_300_000, new_customers: 11 },
    { voucher_id: "v3", code: "SABTUPAGI", used: 6, discount: 300_000, revenue: 1_500_000, new_customers: 2 },
  ],
};
export const channelsEmpty: Channels = { revenue_by_channel: [], links: [], vouchers: [] };

export const orders: Orders = {
  revenue: 7_300_000,
  count: 214,
  tax: 663_000,
  top_items: [
    { name: "Es kopi susu", qty: 182 },
    { name: "Nasi goreng kampung", qty: 96 },
    { name: "Teh tarik", qty: 74 },
  ],
};

export const notifications: Notifications = [
  { channel: "WHATSAPP", sent: 288, failed: 3 },
  { channel: "EMAIL", sent: 140, failed: 1 },
  { channel: "PUSH", sent: 22, failed: 3 },
];
export const notificationsFew: Notifications = [{ channel: "WHATSAPP", sent: 3, failed: 1 }];
