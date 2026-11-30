import { formatRupiah } from "@/lib/format";

/** Ambang sampel: penyebut di bawah ini membuat persen dan perubahan menyesatkan. */
const MIN_SAMPLE = 10;
export const NOT_ENOUGH = "Data belum cukup";

const ID = (n: number, max: number) =>
  n.toLocaleString("id-ID", { maximumFractionDigits: max });

/** Ringkas untuk sumbu dan kartu: Rp18,4 jt, Rp340 rb, Rp900 (dibulatkan ke bawah). */
export function rpShort(n: number): string {
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${sign}Rp${ID(Math.floor(a / 100_000) / 10, 1)} jt`;
  if (a >= 1_000) return `${sign}Rp${ID(Math.floor(a / 1_000), 0)} rb`;
  return `${sign}Rp${ID(a, 0)}`;
}

export const rpFull = (n: number): string => formatRupiah(n);

export function rate(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

export const sampleGate = (whole: number): boolean => whole >= MIN_SAMPLE;

export function pctText(r: number | null, whole: number): string {
  if (r === null || !sampleGate(whole)) return NOT_ENOUGH;
  return `${ID(r * 100, 1)}%`;
}

export type Trend = {
  text: string;
  tone: "good" | "bad" | "flat";
  arrow: "▲" | "▼" | "";
};

const FLAT = (text: string): Trend => ({ text, tone: "flat", arrow: "" });

export function trend(
  cur: number,
  prev: number | null,
  opts: { higherIsBetter: boolean; unit: "pct" | "point"; whole: number },
): Trend {
  if (!sampleGate(opts.whole)) return FLAT(NOT_ENOUGH);
  if (prev === null) return FLAT("tetap");
  let delta: number;
  if (opts.unit === "pct") {
    // Dari 0 ke N bukan "tetap" dan tidak punya persen: anggap sampel belum cukup.
    if (prev === 0) return FLAT(NOT_ENOUGH);
    delta = ((cur - prev) / Math.abs(prev)) * 100;
  } else {
    delta = (cur - prev) * 100;
  }
  const mag = Math.round(Math.abs(delta) * 10) / 10;
  if (mag === 0) return FLAT("tetap");
  const up = delta > 0;
  const good = up === opts.higherIsBetter;
  const unit = opts.unit === "pct" ? "%" : " poin";
  return {
    text: `${up ? "naik" : "turun"} ${ID(mag, opts.unit === "pct" ? 0 : 1)}${unit}`,
    tone: good ? "good" : "bad",
    arrow: up ? "▲" : "▼",
  };
}
