import { buildBookingsHref, DEFAULT_PAGE_SIZE, OWED_FILTER } from "@/app/dashboard/bookings/booking-state";
import { analyticsHref, type AnalyticsParams, type Period } from "@/lib/analytics/params";
import { num } from "@/lib/analytics/view";
import { ROUTES } from "@/lib/routes";

// Murni (tanpa next/link) supaya bisa diuji di test:unit.
const PERIOD_LABEL: Record<Period, string> = { 7: "7 hari", 30: "30 hari", 90: "90 hari", 365: "1 tahun" };

/** Semua tautan kontrol. Periode, banding, dan saringan hidup di URL, bukan state. */
export function controlLinks(p: AnalyticsParams) {
  return {
    periods: ([7, 30, 90, 365] as const).map((period) => ({
      label: PERIOD_LABEL[period],
      on: period === p.period,
      href: analyticsHref({ period }, p),
    })),
    compare: analyticsHref({ compare: !p.compare }, p),
    clearService: analyticsHref({ serviceId: null }, p),
    csv: `${ROUTES.analytics}/csv?${analyticsHref({}, p).split("?")[1]}`,
  };
}

const DATE = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
const parts = (ms: number) => {
  const o = Object.fromEntries(DATE.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { d: o.day, m: o.month, y: o.year };
};

/** "1 sampai 30 Nov 2026"; bulan dan tahun hanya diulang bila berbeda. `to` eksklusif. */
export function rangeText(p: AnalyticsParams): string {
  const a = parts(Date.parse(p.from));
  const b = parts(Date.parse(p.to) - 1);
  const start = a.y !== b.y ? `${a.d} ${a.m} ${a.y}` : a.m !== b.m ? `${a.d} ${a.m}` : a.d;
  return `${start} sampai ${b.d} ${b.m} ${b.y}`;
}

/**
 * Tautan Belum tertagih ke filter Booking `?bayar=SISA`, yang syaratnya persis `owed`
 * di analytics_owed. Booking tidak menyaring per layanan, jadi jumlah hanya disebut
 * tanpa saringan layanan, supaya angka di tautan sama dengan isi daftar.
 */
export function owedLink(p: AnalyticsParams, count: number) {
  return {
    href: buildBookingsHref({ tab: "UPCOMING", q: "", page: 1, size: DEFAULT_PAGE_SIZE, bayar: OWED_FILTER }),
    label: p.serviceId ? "Lihat semua sisa belum ditagih" : `Lihat ${num(count)} booking sisa belum ditagih`,
  };
}
