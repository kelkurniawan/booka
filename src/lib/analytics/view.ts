// Transformasi murni data RPC analitik ke baris tampilan. Tanpa React, tanpa DB.
import { ID_AX, tagOf, type Ax } from "./ax";
import type { CancelCategory } from "./cancel";
import { CHANNEL_LABELS, channelLabel, FUNNEL_STEPS, type FunnelStep, type summarizeFunnel } from "./funnel";
import { ID, pctText, rate, rpShort, sampleGate, trend, type Trend } from "./format";
import type { Bucket, Period } from "./params";
import type { Channels, Loss, Overview, Resources, Timing } from "./types";

export type Color = 1 | 2 | 3 | 4 | 5 | 6;
export type FunnelSummary = ReturnType<typeof summarizeFunnel>;

export const num = (n: number, ax: Ax = ID_AX) => ID(n, 0, ax);
const ratio = (part: number, whole: number) => (whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0);

// Nama hari bahasa Indonesia untuk ekspor CSV (kontrak data tetap Indonesia); tampilan memakai dayShort/dayLong.
export const DAY_LONG = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

/** Nama hari 1 = Senin .. 7 = Minggu dari katalog. */
export const dayShort = (dow: number, ax: Ax = ID_AX) => ax.t(`dayShort.d${dow}`);
export const dayLong = (dow: number, ax: Ax = ID_AX) => ax.t(`dayLong.d${dow}`);

export const periodPhrase = (p: Period, ax: Ax = ID_AX) =>
  p === 365 ? ax.t("period.phrase365") : ax.t("period.phraseDays", { days: p });

/** Kalimat papan "Data sedikit" bila baru ada 1 sampai 9 booking. */
export function fewText(created: number, ax: Ax = ID_AX): string | null {
  if (created <= 0 || sampleGate(created)) return null;
  return ax.t("format.few", { count: created });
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

export function kpiRows(o: Overview, compare = true, ax: Ax = ID_AX): KpiRow[] {
  const c = o.current;
  const p = o.previous;
  const OFF: Trend = { text: ax.t("format.compareOff"), tone: "flat", arrow: "" };
  // Penyebut perubahan = yang lebih kecil dari dua periode, supaya 0 sebelumnya tidak jadi "tetap".
  const t = (cur: number, prev: number | null, higherIsBetter: boolean, unit: "pct" | "point", whole: number) =>
    compare ? trend(cur, prev, { higherIsBetter, unit, whole }, ax) : OFF;
  const r = (part: number, whole: number) => rate(part, whole) ?? 0;
  const pct = (part: number, whole: number) => pctText(rate(part, whole), whole, ax);
  const x = ax.t;
  return [
    {
      id: "revenue", label: x("kpi.revenueLabel"), short: x("kpi.revenueShort"), color: 1,
      value: rpShort(c.revenue, ax),
      note: c.paid_orders > 0
        ? x("kpi.revenueNoteOrders", { bookings: c.paid_bookings, orders: c.paid_orders })
        : x("kpi.revenueNote", { bookings: c.paid_bookings }),
      spark: o.spark.revenue,
      // Uang masuk memuat pesanan meja, jadi sampelnya booking lunas ditambah pesanan lunas.
      trend: t(c.revenue, p.revenue, true, "pct", Math.min(c.paid_bookings + c.paid_orders, p.paid_bookings + p.paid_orders)),
    },
    {
      // Belum tertagih tidak punya angka periode sebelumnya.
      id: "owed", label: x("kpi.owedLabel"), short: x("kpi.owedShort"), color: 4,
      value: rpShort(c.owed, ax), note: x("kpi.owedNote", { count: c.owed_count }), spark: [], trend: null,
    },
    {
      id: "confirmed", label: x("kpi.confirmedLabel"), short: x("kpi.confirmedShort"), color: 2,
      value: num(c.confirmed, ax), note: x("kpi.confirmedNote", { created: c.created }), spark: o.spark.confirmed,
      trend: t(c.confirmed, p.confirmed, true, "pct", Math.min(c.created, p.created)),
    },
    {
      id: "no_show", label: x("kpi.noShowLabel"), short: x("kpi.noShowShort"), color: 3,
      value: pct(c.no_show, c.marked), note: x("kpi.noShowNote", { marked: c.marked }),
      spark: o.spark.no_show,
      trend: t(r(c.no_show, c.marked), r(p.no_show, p.marked), false, "point", Math.min(c.marked, p.marked)),
    },
    {
      id: "cancelled", label: x("kpi.cancelledLabel"), short: x("kpi.cancelledShort"), color: 3,
      value: pct(c.cancelled, c.created), note: x("kpi.cancelledNote", { count: c.cancelled }),
      spark: o.spark.cancelled,
      trend: t(r(c.cancelled, c.created), r(p.cancelled, p.created), false, "point", Math.min(c.created, p.created)),
    },
    {
      id: "returning", label: x("kpi.returningLabel"), short: x("kpi.returningShort"), color: 4,
      value: pct(c.returning, c.confirmed), note: x("kpi.returningNote"), spark: [],
      trend: t(r(c.returning, c.confirmed), r(p.returning, p.confirmed), true, "point", Math.min(c.confirmed, p.confirmed)),
    },
  ];
}

// ---------------------------------------------------------------------------
// Uang masuk

const formatters = new Map<string, Intl.DateTimeFormat>();
// Formatter dibuat sekali per bahasa dan pilihan; membuat Intl.DateTimeFormat di tiap panggilan mahal.
const DATE = (ax: Ax, opts: Intl.DateTimeFormatOptions) => {
  const key = `${tagOf(ax)}:${JSON.stringify(opts)}`;
  let f = formatters.get(key);
  if (!f) formatters.set(key, (f = new Intl.DateTimeFormat(tagOf(ax), { ...opts, timeZone: "UTC" })));
  return f;
};

/** `start` = tanggal Jakarta "YYYY-MM-DD" dari RPC; diformat sebagai UTC supaya tidak bergeser. */
export function bucketLabel(start: string, bucket: Bucket, ax: Ax = ID_AX): { tick: string; full: string } {
  const d = new Date(`${start}T00:00:00Z`);
  const f = (opts: Intl.DateTimeFormatOptions) => DATE(ax, opts).format(d);
  if (bucket === "day") {
    return { tick: f({ day: "numeric" }), full: f({ weekday: "long", day: "numeric", month: "short", year: "numeric" }) };
  }
  if (bucket === "week") {
    return {
      tick: f({ day: "numeric", month: "short" }),
      full: ax.t("bucket.weekStarting", { date: f({ day: "numeric", month: "short", year: "numeric" }) }),
    };
  }
  return { tick: f({ month: "short" }), full: f({ month: "long", year: "numeric" }) };
}

/** Nama satuan ember dari katalog: tunggal ("minggu"), jamak ("weeks"), dan kepala kolom ("Minggu"). */
export function bucketUnit(bucket: Bucket, ax: Ax = ID_AX) {
  return { name: ax.t(`unit.${bucket}`), plural: ax.t(`unit.${bucket}Plural`), head: ax.t(`unit.${bucket}Head`) };
}

// ---------------------------------------------------------------------------
// Funnel

// Kunci katalog `analytics.funnel.*` per langkah funnel.
const FUNNEL_KEY: Record<FunnelStep, string> = {
  views: "views",
  service_views: "serviceViews",
  checkouts: "checkouts",
  booked: "booked",
  paid: "paid",
};
export const funnelLabel = (step: FunnelStep, ax: Ax = ID_AX) => ax.t(`funnel.${FUNNEL_KEY[step]}`);

const funnelAdvice = (step: FunnelStep, ax: Ax) => (step === "views" ? "" : ax.t(`funnel.advice${FUNNEL_KEY[step][0].toUpperCase()}${FUNNEL_KEY[step].slice(1)}`));

export type FunnelView = {
  rows: { key: FunnelStep; label: string; n: number; count: string; width: number; dropN: number; drop: string; worst: boolean }[];
  worst: FunnelStep | null;
  insight: string | null;
};

export function funnelRows(f: FunnelSummary, ax: Ax = ID_AX): FunnelView {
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
    const drop = i === 0 ? "" : `${dropN > 0 ? "-" : ""}${num(dropN, ax)}${sampleGate(prev) ? ` (${pctText(dr, prev, ax)})` : ""}`;
    return { key: s.key, label: funnelLabel(s.key, ax), n: s.count, count: num(s.count, ax), width: ratio(s.count, top) * 100, dropN, drop, worst: false };
  });
  for (const r of rows) r.worst = r.key === worst;
  const w: FunnelStep | null = worst;
  const insight = w
    ? ax.t("funnel.insight", {
        step: funnelLabel(w, ax),
        pct: pctText(worstRate, f.steps[FUNNEL_STEPS.indexOf(w) - 1].count, ax),
        advice: funnelAdvice(w, ax),
      })
    : null;
  return { rows, worst, insight };
}

// ---------------------------------------------------------------------------
// Kehilangan

const CANCEL_COLOR: Color[] = [3, 1, 2, 4, 5, 6];

// Kunci katalog `analytics.cancel.*` per kategori batal.
const CANCEL_KEY: Record<CancelCategory, string> = {
  PAYMENT_EXPIRED: "paymentExpired",
  CUSTOMER: "customer",
  MERCHANT: "merchant",
  REQUEST_REJECTED: "requestRejected",
  REQUEST_EXPIRED: "requestExpired",
  OTHER: "other",
};
export const cancelLabel = (c: CancelCategory, ax: Ax = ID_AX) => ax.t(`cancel.${CANCEL_KEY[c]}`);

export function cancelRows(l: Loss, ax: Ax = ID_AX) {
  const sorted = [...l.cancels].sort((a, b) => b.n - a.n);
  const max = sorted[0]?.n ?? 0;
  return {
    total: sorted.reduce((a, c) => a + c.n, 0),
    rows: sorted.map((c, i) => ({
      category: c.category, label: cancelLabel(c.category, ax), n: c.n, width: ratio(c.n, max) * 100, color: CANCEL_COLOR[i] ?? 6,
    })),
  };
}

export function insightCancel(l: Loss, ax: Ax = ID_AX): string | null {
  const { total, rows } = cancelRows(l, ax);
  const key = rows[0] ? CANCEL_KEY[rows[0].category] : "";
  return sampleGate(total) && rows[0] ? ax.t(`cancel.advice${key[0].toUpperCase()}${key.slice(1)}`) : null;
}

export function noShowRows(l: Loss, ax: Ax = ID_AX) {
  const rows = l.no_show_by_dow.map((d) => {
    const ok = sampleGate(d.marked);
    const r = ok ? ratio(d.no_show, d.marked) : 0;
    return {
      dow: d.dow, day: dayShort(d.dow, ax), long: dayLong(d.dow, ax), marked: d.marked, no_show: d.no_show,
      ratio: r, pct: ok ? pctText(r, d.marked, ax) : "", full: pctText(rate(d.no_show, d.marked), d.marked, ax), worst: false,
    };
  });
  const max = Math.max(0, ...rows.map((r) => r.ratio));
  if (max > 0) for (const r of rows) r.worst = r.ratio === max;
  return rows;
}

export function insightNoShow(l: Loss, ax: Ax = ID_AX): string | null {
  const w = noShowRows(l, ax).find((r) => r.worst);
  return w ? ax.t("noShow.insight", { day: w.long }) : null;
}

// ---------------------------------------------------------------------------
// Waktu

export function heatLevel(n: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (n <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((n / max) * 4))) as 1 | 2 | 3 | 4;
}

// `key` = kunci katalog `analytics.heatmap.<key>` dan `<key>Lower` (bentuk huruf kecil untuk kalimat).
const PARTS = [
  { key: "morning", from: 0, to: 11 },
  { key: "noon", from: 11, to: 15 },
  { key: "afternoon", from: 15, to: 18 },
  { key: "evening", from: 18, to: 24 },
];
export const partLabels = (ax: Ax = ID_AX) => PARTS.map((p) => ax.t(`heatmap.${p.key}`));

export function heatGrid(t: Pick<Timing, "heat" | "hours">, ax: Ax = ID_AX) {
  const hours: number[] = [];
  for (let h = t.hours.start; h < t.hours.end; h++) hours.push(h);
  const at = (dow: number, hour: number) => t.heat.find((c) => c.dow === dow && c.hour === hour)?.n ?? 0;
  const max = Math.max(0, ...t.heat.map((c) => c.n));
  const dows = [1, 2, 3, 4, 5, 6, 7];
  const days = dows.map((dow) => ({
    dow, day: dayShort(dow, ax),
    cells: hours.map((hour) => {
      const n = at(dow, hour);
      const day = dayLong(dow, ax);
      return {
        hour, n, level: heatLevel(n, max),
        label: ax.t("heatmap.cellLabel", { day, hour }),
        aria: ax.t("heatmap.cellAria", { day, hour, count: n }),
      };
    }),
  }));
  // Versi HP: jam dikelompokkan per bagian hari.
  const partN = dows.map((dow) => PARTS.map((p) => t.heat.filter((c) => c.dow === dow && c.hour >= p.from && c.hour < p.to).reduce((a, c) => a + c.n, 0)));
  const partMax = Math.max(0, ...partN.flat());
  const parts = dows.map((dow, i) => ({
    dow, day: dayShort(dow, ax),
    cells: PARTS.map((p, j) => ({
      n: partN[i][j], level: heatLevel(partN[i][j], partMax),
      aria: ax.t("heatmap.partAria", { day: dayLong(dow, ax), part: ax.t(`heatmap.${p.key}Lower`), count: partN[i][j] }),
    })),
  }));
  const peak = [...t.heat].sort((a, b) => b.n - a.n)[0];
  const peakText = peak && peak.n > 0
    ? ax.t("heatmap.peak", { day: dayLong(peak.dow, ax), hour: peak.hour })
    : ax.t("heatmap.empty");
  return { hours, days, parts, max, peakText };
}

const LEAD_KEY: Record<Timing["lead"][number]["bucket"], string> = {
  SAME_DAY: "sameDay",
  D1_2: "d1to2",
  D3_7: "d3to7",
  GT_7: "over7",
};
const LEAD_COLOR: Color[] = [5, 2, 1, 4];

export function leadRows(t: Pick<Timing, "lead">, ax: Ax = ID_AX) {
  const total = t.lead.reduce((a, l) => a + l.n, 0);
  const max = Math.max(0, ...t.lead.map((l) => l.n));
  return t.lead.map((l, i) => {
    const pct = pctText(rate(l.n, total), total, ax);
    return { label: ax.t(`lead.${LEAD_KEY[l.bucket]}`), n: l.n, pct, value: pct === ax.t("format.notEnough") ? num(l.n, ax) : pct, width: ratio(l.n, max) * 100, color: LEAD_COLOR[i] ?? 6 };
  });
}

// ---------------------------------------------------------------------------
// Sumber daya

export type UtilGroup = {
  kind: "staff" | "courts" | "tables";
  title: string;
  rows: { id: string; name: string; ratio: number; pct: string; detail: string; color: Color }[];
};

const hoursText = (min: number, ax: Ax) => ID(min / 60, 1, ax);

export function utilRows(r: Resources, ax: Ax = ID_AX): UtilGroup[] {
  const groups: [UtilGroup["kind"], string, { id: string; name: string; booked_min: number; available_min: number }[] | null][] = [
    ["staff", ax.t("utilization.staff"), r.staff],
    ["courts", ax.t("utilization.courts"), r.courts],
    ["tables", ax.t("utilization.tables"), r.tables?.map((t) => ({ ...t, name: t.label })) ?? null],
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
            ? ax.t("utilization.detail", { booked: hoursText(u.booked_min, ax), available: hoursText(u.available_min, ax) })
            : ax.t("utilization.detailNoHours", { booked: hoursText(u.booked_min, ax) }),
          color: (q >= 0.75 ? 4 : q >= 0.5 ? 1 : 2) as Color,
        };
      }),
    }));
}

export function insightUtil(g: UtilGroup, ax: Ax = ID_AX): string | null {
  const rows = g.rows.filter((u) => u.pct !== "");
  if (rows.length === 0) return ax.t("utilization.emptyHint");
  const low = [...rows].sort((a, b) => a.ratio - b.ratio)[0];
  if (low.ratio < 0.5) return ax.t("utilization.lowHours", { name: low.name, pct: low.pct });
  if (low.ratio >= 0.75) return ax.t("utilization.nearlyFull");
  return null;
}

// ---------------------------------------------------------------------------
// Kanal

// Urutan CHANNEL_LABELS: Bio Instagram, iklan Meta, iklan TikTok, status WhatsApp, langsung.
const CHANNEL_COLOR: Color[] = [1, 3, 6, 2, 4];

// Kunci katalog `analytics.channels.*` sejajar urutan CHANNEL_LABELS.
const CHANNEL_KEY = ["igBio", "metaAds", "tiktokAds", "waStatus", "direct"] as const;

export function channelRows(channels: FunnelSummary["channels"], revenue: Channels["revenue_by_channel"], ax: Ax = ID_AX) {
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
      name: ax.t(`channels.${CHANNEL_KEY[CHANNEL_LABELS.indexOf(l)]}`), visits, booked: c?.booked ?? 0, paid, revenue: money.get(l) ?? 0,
      ratio: ratio(paid, visits), cr: pctText(rate(Math.min(paid, visits), visits), visits, ax),
      color: CHANNEL_COLOR[CHANNEL_LABELS.indexOf(l)],
    };
  });
}
