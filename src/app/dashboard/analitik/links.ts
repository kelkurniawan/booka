import { buildBookingsHref, DEFAULT_PAGE_SIZE, OWED_FILTER } from "@/app/dashboard/bookings/booking-state";
import { ID_AX, tagOf, type Ax } from "@/lib/analytics/ax";
import { analyticsHref, type AnalyticsParams, type Period } from "@/lib/analytics/params";
import { ROUTES } from "@/lib/routes";

// Murni (tanpa next/link) supaya bisa diuji di test:unit.
// Kunci katalog `analytics.controls.period*` per periode.
const PERIOD_KEY: Record<Period, string> = { 7: "period7", 30: "period30", 90: "period90", 365: "period365" };

/** Semua tautan kontrol. Periode, banding, dan saringan hidup di URL, bukan state. */
export function controlLinks(p: AnalyticsParams, ax: Ax = ID_AX) {
  return {
    periods: ([7, 30, 90, 365] as const).map((period) => ({
      label: ax.t(`controls.${PERIOD_KEY[period]}`),
      on: period === p.period,
      href: analyticsHref({ period }, p),
    })),
    compare: analyticsHref({ compare: !p.compare }, p),
    clearService: analyticsHref({ serviceId: null }, p),
    csv: `${ROUTES.analytics}/csv?${analyticsHref({}, p).split("?")[1]}`,
  };
}

const date = (ax: Ax) =>
  new Intl.DateTimeFormat(tagOf(ax), { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
const parts = (ms: number, ax: Ax) => {
  const o = Object.fromEntries(date(ax).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { d: o.day, m: o.month, y: o.year };
};

/** "1 sampai 30 Nov 2026"; bulan dan tahun hanya diulang bila berbeda. `to` eksklusif. */
export function rangeText(p: AnalyticsParams, ax: Ax = ID_AX): string {
  // Bahasa lain: dua tanggal penuh dari Intl, karena urutan hari-bulan-tahun berbeda per bahasa.
  if (ax.locale !== "id") {
    const f = date(ax);
    return ax.t("controls.range", { start: f.format(Date.parse(p.from)), end: f.format(Date.parse(p.to) - 1) });
  }
  const a = parts(Date.parse(p.from), ax);
  const b = parts(Date.parse(p.to) - 1, ax);
  const start = a.y !== b.y ? `${a.d} ${a.m} ${a.y}` : a.m !== b.m ? `${a.d} ${a.m}` : a.d;
  return ax.t("controls.range", { start, end: `${b.d} ${b.m} ${b.y}` });
}

/**
 * Tautan Belum tertagih ke filter Booking `?bayar=SISA`, yang syaratnya persis `owed`
 * di analytics_owed. Booking tidak menyaring per layanan, jadi jumlah hanya disebut
 * tanpa saringan layanan, supaya angka di tautan sama dengan isi daftar.
 */
export function owedLink(p: AnalyticsParams, count: number, ax: Ax = ID_AX) {
  return {
    href: buildBookingsHref({ tab: "UPCOMING", q: "", page: 1, size: DEFAULT_PAGE_SIZE, bayar: OWED_FILTER }),
    label: p.serviceId ? ax.t("controls.owedAll") : ax.t("controls.owedCount", { count }),
  };
}
