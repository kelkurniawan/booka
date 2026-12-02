import { formatRupiah } from "@/lib/format";

import { ID_AX, tagOf, type Ax } from "./ax";

/** Ambang sampel: penyebut di bawah ini membuat persen dan perubahan menyesatkan. */
const MIN_SAMPLE = 10;
/** Teks bahasa Indonesia; teks tampil lewat `ax.t("format.notEnough")`. */
export const NOT_ENOUGH = "Data belum cukup";

export const ID = (n: number, max: number, ax: Ax = ID_AX) =>
  n.toLocaleString(tagOf(ax), { maximumFractionDigits: max });

/** Ringkas untuk sumbu dan kartu: Rp18,4 jt, Rp340 rb, Rp900 (dibulatkan ke bawah). */
export function rpShort(n: number, ax: Ax = ID_AX): string {
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  // Mandarin dan Jepang menghitung per 万 (10.000): Rp1.840万, bukan juta/ribu; di bawah 1万 angka penuh.
  if (ax.locale === "zh" || ax.locale === "ja") {
    return a >= 10_000
      ? ax.t("format.million", { sign, value: ID(Math.floor(a / 1_000) / 10, 1, ax) })
      : `${sign}Rp${ID(a, 0, ax)}`;
  }
  if (a >= 1_000_000) return ax.t("format.million", { sign, value: ID(Math.floor(a / 100_000) / 10, 1, ax) });
  if (a >= 1_000) return ax.t("format.thousand", { sign, value: ID(Math.floor(a / 1_000), 0, ax) });
  return `${sign}Rp${ID(a, 0, ax)}`;
}

export const rpFull = (n: number): string => formatRupiah(n);

export function rate(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

export const sampleGate = (whole: number): boolean => whole >= MIN_SAMPLE;

export function pctText(r: number | null, whole: number, ax: Ax = ID_AX): string {
  if (r === null || !sampleGate(whole)) return ax.t("format.notEnough");
  return `${ID(r * 100, 1, ax)}%`;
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
  ax: Ax = ID_AX,
): Trend {
  if (!sampleGate(opts.whole)) return FLAT(ax.t("format.notEnough"));
  if (prev === null) return FLAT(ax.t("format.flat"));
  let delta: number;
  if (opts.unit === "pct") {
    // Dari 0 ke N bukan "tetap" dan tidak punya persen: anggap sampel belum cukup.
    if (prev === 0) return FLAT(ax.t("format.notEnough"));
    delta = ((cur - prev) / Math.abs(prev)) * 100;
  } else {
    delta = (cur - prev) * 100;
  }
  const mag = Math.round(Math.abs(delta) * 10) / 10;
  if (mag === 0) return FLAT(ax.t("format.flat"));
  const up = delta > 0;
  const good = up === opts.higherIsBetter;
  const key = `${up ? "up" : "down"}${opts.unit === "pct" ? "Pct" : "Point"}`;
  return {
    text: ax.t(`format.${key}`, { value: ID(mag, opts.unit === "pct" ? 0 : 1, ax) }),
    tone: good ? "good" : "bad",
    arrow: up ? "▲" : "▼",
  };
}
