export type Period = 7 | 30 | 90 | 365;
export type Bucket = "day" | "week" | "month";
export type AnalyticsParams = {
  period: Period;
  compare: boolean;
  serviceId: string | null;
  from: string;
  to: string;
  bucket: Bucket;
};

const PERIODS: Period[] = [7, 30, 90, 365];
const BUCKET: Record<Period, Bucket> = { 7: "day", 30: "day", 90: "week", 365: "month" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WIB_MS = 7 * 3600_000;
const DAY_MS = 86_400_000;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parseAnalyticsParams(
  sp: Record<string, string | string[] | undefined>,
  now: Date,
): AnalyticsParams {
  const n = Number(first(sp.periode));
  const period = (PERIODS as number[]).includes(n) ? (n as Period) : 30;
  const layanan = first(sp.layanan);
  // Akhir periode = awal hari besok WIB (UTC+7 tetap, tanpa DST).
  const todayStart = Math.floor((now.getTime() + WIB_MS) / DAY_MS) * DAY_MS - WIB_MS;
  const to = todayStart + DAY_MS;
  return {
    period,
    compare: first(sp.banding) !== "0",
    serviceId: layanan && UUID.test(layanan) ? layanan : null,
    from: new Date(to - period * DAY_MS).toISOString(),
    to: new Date(to).toISOString(),
    bucket: BUCKET[period],
  };
}

export function analyticsHref(
  p: Partial<{ period: Period; compare: boolean; serviceId: string | null }>,
  base: AnalyticsParams,
): string {
  const period = p.period ?? base.period;
  const compare = p.compare ?? base.compare;
  const serviceId = "serviceId" in p ? p.serviceId : base.serviceId;
  const q = new URLSearchParams({ periode: String(period) });
  if (!compare) q.set("banding", "0");
  if (serviceId) q.set("layanan", serviceId);
  return `/dashboard/analitik?${q}`;
}
