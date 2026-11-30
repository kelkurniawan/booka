// Transformasi murni data RPC analitik ke baris tampilan. Tanpa React, tanpa DB.
import { CANCEL_LABEL, type CancelCategory } from "./cancel";
import { CHANNEL_LABELS, channelLabel, FUNNEL_STEPS, type FunnelStep, type summarizeFunnel } from "./funnel";
import { NOT_ENOUGH, pctText, rate, rpShort, sampleGate, trend, type Trend } from "./format";
import type { Bucket, Period } from "./params";
import type { Channels, Loss, Overview, Resources, Timing } from "./types";

export type Color = 1 | 2 | 3 | 4 | 5 | 6;
export type FunnelSummary = ReturnType<typeof summarizeFunnel>;

export const num = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 0 });
const ratio = (part: number, whole: number) => (whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0);

export const DAY_SHORT = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
export const DAY_LONG = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

export const periodPhrase = (p: Period) => (p === 365 ? "setahun terakhir" : `${p} hari terakhir`);

/** Kalimat papan "Data sedikit" bila baru ada 1 sampai 9 booking. */
export function fewText(created: number): string | null {
  if (created <= 0 || sampleGate(created)) return null;
  return `Baru ${num(created)} booking di rentang ini. Persentase dan perbandingan muncul setelah 10 booking supaya tidak menyesatkan.`;
}

// ---------------------------------------------------------------------------
// Kartu ringkasan

export type KpiId = "revenue" | "owed" | "confirmed" | "no_show" | "cancelled" | "returning";

export type KpiRow = {
  /** Kunci stabil untuk dicocokkan pemanggil (jangan cocokkan label). */
  id: KpiId;
  label: string;
  short: string;
  value: string;
  note: string;
  trend: Trend | null;
  spark: number[];
  color: Color;
};

const OFF: Trend = { text: "perbandingan mati", tone: "flat", arrow: "" };

export function kpiRows(o: Overview, compare = true): KpiRow[] {
  const c = o.current;
  const p = o.previous;
  // Penyebut perubahan = yang lebih kecil dari dua periode, supaya 0 sebelumnya tidak jadi "tetap".
  const t = (cur: number, prev: number | null, higherIsBetter: boolean, unit: "pct" | "point", whole: number) =>
    compare ? trend(cur, prev, { higherIsBetter, unit, whole }) : OFF;
  const r = (part: number, whole: number) => rate(part, whole) ?? 0;
  return [
    {
      id: "revenue", label: "Uang masuk", short: "Uang masuk", color: 1,
      value: rpShort(c.revenue), note: c.paid_orders > 0 ? `dari ${num(c.paid_bookings)} booking dan ${num(c.paid_orders)} pesanan meja` : `dari ${num(c.paid_bookings)} booking dibayar`, spark: o.spark.revenue,
      // Uang masuk memuat pesanan meja, jadi sampelnya booking lunas ditambah pesanan lunas.
      trend: t(c.revenue, p.revenue, true, "pct", Math.min(c.paid_bookings + c.paid_orders, p.paid_bookings + p.paid_orders)),
    },
    {
      // Belum tertagih tidak punya angka periode sebelumnya.
      id: "owed", label: "Belum tertagih", short: "Belum tertagih", color: 4,
      value: rpShort(c.owed), note: `${num(c.owed_count)} booking bayar di tempat`, spark: [], trend: null,
    },
    {
      id: "confirmed", label: "Booking terkonfirmasi", short: "Terkonfirmasi", color: 2,
      value: num(c.confirmed), note: `dari ${num(c.created)} yang dibuat`, spark: o.spark.confirmed,
      trend: t(c.confirmed, p.confirmed, true, "pct", Math.min(c.created, p.created)),
    },
    {
      id: "no_show", label: "Tidak datang", short: "Tidak datang", color: 3,
      value: pctText(rate(c.no_show, c.marked), c.marked), note: `dari ${num(c.marked)} yang ditandai`,
      spark: o.spark.no_show,
      trend: t(r(c.no_show, c.marked), r(p.no_show, p.marked), false, "point", Math.min(c.marked, p.marked)),
    },
    {
      id: "cancelled", label: "Batal", short: "Batal", color: 3,
      value: pctText(rate(c.cancelled, c.created), c.created), note: `${num(c.cancelled)} booking`,
      spark: o.spark.cancelled,
      trend: t(r(c.cancelled, c.created), r(p.cancelled, p.created), false, "point", Math.min(c.created, p.created)),
    },
    {
      id: "returning", label: "Pelanggan kembali", short: "Kembali", color: 4,
      value: pctText(rate(c.returning, c.confirmed), c.confirmed), note: "pernah booking sebelumnya", spark: [],
      trend: t(r(c.returning, c.confirmed), r(p.returning, p.confirmed), true, "point", Math.min(c.confirmed, p.confirmed)),
    },
  ];
}

// ---------------------------------------------------------------------------
// Uang masuk

const DATE = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("id-ID", { ...opts, timeZone: "UTC" });
const D_NUM = DATE({ day: "numeric" });
const D_SHORT = DATE({ day: "numeric", month: "short" });
const D_LONG = DATE({ weekday: "long", day: "numeric", month: "short", year: "numeric" });
const D_WEEK = DATE({ day: "numeric", month: "short", year: "numeric" });
const M_SHORT = DATE({ month: "short" });
const M_LONG = DATE({ month: "long", year: "numeric" });

/** `start` = tanggal Jakarta "YYYY-MM-DD" dari RPC; diformat sebagai UTC supaya tidak bergeser. */
export function bucketLabel(start: string, bucket: Bucket): { tick: string; full: string } {
  const d = new Date(`${start}T00:00:00Z`);
  if (bucket === "day") return { tick: D_NUM.format(d), full: D_LONG.format(d) };
  if (bucket === "week") return { tick: D_SHORT.format(d), full: `Minggu mulai ${D_WEEK.format(d)}` };
  return { tick: M_SHORT.format(d), full: M_LONG.format(d) };
}

export const BUCKET_NAME: Record<Bucket, string> = { day: "hari", week: "minggu", month: "bulan" };

// ---------------------------------------------------------------------------
// Funnel

export const FUNNEL_LABEL: Record<FunnelStep, string> = {
  views: "Kunjungan",
  service_views: "Memilih layanan",
  checkouts: "Isi data diri",
  booked: "Booking dibuat",
  paid: "Dibayar online",
};

const FUNNEL_ADVICE: Record<FunnelStep, string> = {
  views: "",
  service_views: "Tampilkan harga dan foto di setiap layanan supaya lebih yakin memilih.",
  checkouts: "Pastikan jam kosong mudah ditemukan; tambah jam buka bila sering penuh.",
  booked: "Kurangi isian data diri yang wajib supaya lebih cepat selesai.",
  paid: "Ingatkan pelanggan membayar lewat WhatsApp sebelum batas waktunya.",
};

export type FunnelView = {
  rows: { key: FunnelStep; label: string; n: number; count: string; width: number; dropN: number; drop: string; worst: boolean }[];
  worst: FunnelStep | null;
  insight: string | null;
};

export function funnelRows(f: FunnelSummary): FunnelView {
  const top = f.steps[0]?.count ?? 0;
  let worst: FunnelStep | null = null;
  let worstRate = 0;
  const rows = f.steps.map((s, i) => {
    const prev = i === 0 ? 0 : f.steps[i - 1].count;
    // Langkah bisa naik (booking manual, bayar tanpa sesi): yang berhenti dijepit 0.
    const dropN = i === 0 ? 0 : Math.max(0, prev - s.count);
    const dr = rate(dropN, prev);
    if (i > 0 && dr !== null && dr > worstRate && sampleGate(prev)) {
      worstRate = dr;
      worst = s.key;
    }
    const drop = i === 0 ? "" : `${dropN > 0 ? "-" : ""}${num(dropN)}${sampleGate(prev) ? ` (${pctText(dr, prev)})` : ""}`;
    return { key: s.key, label: FUNNEL_LABEL[s.key], n: s.count, count: num(s.count), width: ratio(s.count, top) * 100, dropN, drop, worst: false };
  });
  for (const r of rows) r.worst = r.key === worst;
  const w: FunnelStep | null = worst;
  const insight = w
    ? `Paling banyak berhenti di "${FUNNEL_LABEL[w]}": ${pctText(worstRate, f.steps[FUNNEL_STEPS.indexOf(w) - 1].count)} tidak lanjut. ${FUNNEL_ADVICE[w]}`
    : null;
  return { rows, worst, insight };
}

// ---------------------------------------------------------------------------
// Kehilangan

const CANCEL_COLOR: Color[] = [3, 1, 2, 4, 5, 6];

export function cancelRows(l: Loss) {
  const sorted = [...l.cancels].sort((a, b) => b.n - a.n);
  const max = sorted[0]?.n ?? 0;
  return {
    total: sorted.reduce((a, c) => a + c.n, 0),
    rows: sorted.map((c, i) => ({
      category: c.category, label: CANCEL_LABEL[c.category], n: c.n, width: ratio(c.n, max) * 100, color: CANCEL_COLOR[i] ?? 6,
    })),
  };
}

const CANCEL_ADVICE: Record<CancelCategory, string> = {
  PAYMENT_EXPIRED: "DP yang tidak dibayar tepat waktu paling sering. Perpanjang batas bayar di Pengaturan.",
  CUSTOMER: "Pelanggan paling sering membatalkan sendiri. Tulis kebijakan batal di Pengaturan supaya jelas sejak awal.",
  MERCHANT: "Paling sering Anda yang membatalkan. Rapikan jam buka supaya slot yang tidak bisa dilayani tidak tampil.",
  REQUEST_REJECTED: "Permintaan paling sering ditolak. Tampilkan hanya jam yang memang bisa dilayani.",
  REQUEST_EXPIRED: "Permintaan sering kedaluwarsa sebelum dijawab. Nyalakan notifikasi supaya cepat membalas.",
  OTHER: "Sebagian besar batal tanpa alasan tercatat.",
};

export function insightCancel(l: Loss): string | null {
  const { total, rows } = cancelRows(l);
  return sampleGate(total) && rows[0] ? CANCEL_ADVICE[rows[0].category] : null;
}

export function noShowRows(l: Loss) {
  const rows = l.no_show_by_dow.map((d) => {
    const ok = sampleGate(d.marked);
    const r = ok ? ratio(d.no_show, d.marked) : 0;
    return {
      dow: d.dow, day: DAY_SHORT[d.dow - 1], long: DAY_LONG[d.dow - 1], marked: d.marked, no_show: d.no_show,
      ratio: r, pct: ok ? pctText(r, d.marked) : "", full: pctText(rate(d.no_show, d.marked), d.marked), worst: false,
    };
  });
  const max = Math.max(0, ...rows.map((r) => r.ratio));
  if (max > 0) for (const r of rows) r.worst = r.ratio === max;
  return rows;
}

export function insightNoShow(l: Loss): string | null {
  const w = noShowRows(l).find((r) => r.worst);
  return w ? `${w.long} paling sering kosong. Minta DP untuk slot ${w.long}.` : null;
}

// ---------------------------------------------------------------------------
// Waktu

export function heatLevel(n: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (n <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((n / max) * 4))) as 1 | 2 | 3 | 4;
}

const PARTS = [
  { label: "Pagi", from: 0, to: 11 },
  { label: "Siang", from: 11, to: 15 },
  { label: "Sore", from: 15, to: 18 },
  { label: "Malam", from: 18, to: 24 },
];
export const PART_LABELS = PARTS.map((p) => p.label);

export function heatGrid(t: Pick<Timing, "heat" | "hours">) {
  const hours: number[] = [];
  for (let h = t.hours.start; h < t.hours.end; h++) hours.push(h);
  const at = (dow: number, hour: number) => t.heat.find((c) => c.dow === dow && c.hour === hour)?.n ?? 0;
  const max = Math.max(0, ...t.heat.map((c) => c.n));
  const dows = [1, 2, 3, 4, 5, 6, 7];
  const days = dows.map((dow) => ({
    dow, day: DAY_SHORT[dow - 1],
    cells: hours.map((hour) => {
      const n = at(dow, hour);
      return { hour, n, level: heatLevel(n, max), label: `${DAY_LONG[dow - 1]} jam ${hour}.00`, aria: `${DAY_LONG[dow - 1]} jam ${hour}.00: ${num(n)} booking` };
    }),
  }));
  // Versi HP: jam dikelompokkan per bagian hari.
  const partN = dows.map((dow) => PARTS.map((p) => t.heat.filter((c) => c.dow === dow && c.hour >= p.from && c.hour < p.to).reduce((a, c) => a + c.n, 0)));
  const partMax = Math.max(0, ...partN.flat());
  const parts = dows.map((dow, i) => ({
    dow, day: DAY_SHORT[dow - 1],
    cells: PARTS.map((p, j) => ({ n: partN[i][j], level: heatLevel(partN[i][j], partMax), aria: `${DAY_LONG[dow - 1]} ${p.label.toLowerCase()}: ${num(partN[i][j])} booking` })),
  }));
  const peak = [...t.heat].sort((a, b) => b.n - a.n)[0];
  const peakText = peak && peak.n > 0 ? `Paling ramai ${DAY_LONG[peak.dow - 1]} jam ${peak.hour}.00.` : "Belum ada booking di rentang ini.";
  return { hours, days, parts, max, peakText };
}

const LEAD_LABEL: Record<Timing["lead"][number]["bucket"], string> = {
  SAME_DAY: "Hari yang sama",
  D1_2: "1 sampai 2 hari",
  D3_7: "3 sampai 7 hari",
  GT_7: "Lebih dari 7 hari",
};
const LEAD_COLOR: Color[] = [5, 2, 1, 4];

export function leadRows(t: Pick<Timing, "lead">) {
  const total = t.lead.reduce((a, l) => a + l.n, 0);
  const max = Math.max(0, ...t.lead.map((l) => l.n));
  return t.lead.map((l, i) => {
    const pct = pctText(rate(l.n, total), total);
    return { label: LEAD_LABEL[l.bucket], n: l.n, pct, value: pct === NOT_ENOUGH ? num(l.n) : pct, width: ratio(l.n, max) * 100, color: LEAD_COLOR[i] ?? 6 };
  });
}

// ---------------------------------------------------------------------------
// Sumber daya

export type UtilGroup = {
  kind: "staff" | "courts" | "tables";
  title: string;
  rows: { id: string; name: string; ratio: number; pct: string; detail: string; color: Color }[];
};

const hoursText = (min: number) => (min / 60).toLocaleString("id-ID", { maximumFractionDigits: 1 });

export function utilRows(r: Resources): UtilGroup[] {
  const groups: [UtilGroup["kind"], string, { id: string; name: string; booked_min: number; available_min: number }[] | null][] = [
    ["staff", "Staf terisi", r.staff],
    ["courts", "Lapangan terisi", r.courts],
    ["tables", "Meja terisi", r.tables?.map((t) => ({ ...t, name: t.label })) ?? null],
  ];
  return groups
    .filter(([, , list]) => list && list.length > 0)
    .map(([kind, title, list]) => ({
      kind, title,
      rows: list!.map((u) => {
        // Menit terisi bisa melebihi jam buka (booking melewati akhir periode): bar dijepit 100%.
        const q = ratio(u.booked_min, u.available_min);
        return {
          id: u.id, name: u.name, ratio: q,
          pct: u.available_min > 0 ? `${Math.round(q * 100)}%` : "",
          detail: u.available_min > 0
            ? `${hoursText(u.booked_min)} dari ${hoursText(u.available_min)} jam`
            : `${hoursText(u.booked_min)} jam, jam buka belum diatur`,
          color: (q >= 0.75 ? 4 : q >= 0.5 ? 1 : 2) as Color,
        };
      }),
    }));
}

export const UTIL_EMPTY = "Atur jam buka supaya persentase terisi bisa dihitung";

export function insightUtil(g: UtilGroup): string | null {
  const rows = g.rows.filter((u) => u.pct !== "");
  if (rows.length === 0) return UTIL_EMPTY;
  const low = [...rows].sort((a, b) => a.ratio - b.ratio)[0];
  if (low.ratio < 0.5) return `${low.name} masih punya banyak jam kosong (terisi ${low.pct}).`;
  if (low.ratio >= 0.75) return "Semua hampir penuh. Pertimbangkan menambah jam buka.";
  return null;
}

// ---------------------------------------------------------------------------
// Kanal

// Urutan CHANNEL_LABELS: Bio Instagram, iklan Meta, iklan TikTok, status WhatsApp, langsung.
const CHANNEL_COLOR: Color[] = [1, 3, 6, 2, 4];

export function channelRows(channels: FunnelSummary["channels"], revenue: Channels["revenue_by_channel"]) {
  const money = new Map<string, number>();
  for (const r of revenue) {
    const l = channelLabel(r.channel);
    money.set(l, (money.get(l) ?? 0) + r.revenue);
  }
  return CHANNEL_LABELS.filter((l) => money.has(l) || channels.some((c) => c.channel === l)).map((l) => {
    const c = channels.find((x) => x.channel === l);
    const visits = c?.views ?? 0;
    const paid = c?.paid ?? 0;
    return {
      name: l as string, visits, booked: c?.booked ?? 0, paid, revenue: money.get(l) ?? 0,
      ratio: ratio(paid, visits), cr: pctText(rate(Math.min(paid, visits), visits), visits),
      color: CHANNEL_COLOR[CHANNEL_LABELS.indexOf(l)],
    };
  });
}
