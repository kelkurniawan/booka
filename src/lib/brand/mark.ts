/**
 * Satu-satunya sumber bentuk simbol Marky "Lingkar" (DECISIONS #53): huruf m
 * yang dilingkari spidol, seperti tanggal di kalender. Dipakai komponen React,
 * skrip ikon (scripts/brand-icons.mts), dan gambar OG. Modul murni: aman
 * diimpor dari kode server, klien, dan tes.
 *
 * Simbolnya satu goresan. MARK_TRANSFORM memipihkan ujung goresan menjadi ujung
 * spidol miring 45 derajat, jadi koordinat MARK_PATH ada di ruang sebelum
 * transform, bukan di viewBox.
 */
export const MARK_PATH =
  "M-13.11 -12.77 C-11.02 -6.19 -10.01 -0.69 -8.62 4.97 M-9.6 0.75 L-10.62 -3.55 C-11.45 -9.54 -5.05 -13.24 -1.42 -6.03 C1.18 -0.5 1.11 3.91 2.88 9.73 M1.8 5.6 L1.02 1.72 C0.05 -4.78 6.45 -8.48 10.39 -0.5 C13.32 5.79 11.32 9.41 15.98 14.52 C22.8 21.79 32.21 19.97 25.09 4.32 C16.57 -13.18 -2.06 -25.98 -13.69 -29.52 C-29.61 -34.21 -34.94 -25.62 -26.42 -8.12 C-17.27 10.91 3.4 27.09 19.31 31.78 C25.74 33.48 29.99 33.02 33 31.09";
export const MARK_STROKE = 6.29;
export const MARK_TRANSFORM = "translate(50 50) matrix(1.707 -0.707 -0.707 1.707 0 0)";

/** Tinta dan kertas landing dalam hex: sharp dan Satori tidak membaca oklch. */
export const INK_HEX = "#1d1814";
export const PAPER_HEX = "#f7f3ef";

export type MarkSvgOptions = {
  /** Warna simbol. Bawaan tinta. */
  color?: string;
  /** Lebar dan tinggi dalam px; tanpa nilai, SVG mengikuti wadahnya. */
  size?: number;
  /** Berganti ke warna kertas saat prefers-color-scheme: dark (favicon). */
  adaptive?: boolean;
  /** Kotak latar (ikon aplikasi): simbol diperkecil `scale` di tengahnya. */
  tile?: { background: string; radius: number; scale: number };
};

export function markSvg({
  color = INK_HEX,
  size,
  adaptive = false,
  tile,
}: MarkSvgOptions): string {
  const dims = size ? ` width="${size}" height="${size}"` : "";
  const style = adaptive
    ? `<style>.m{stroke:${color}}@media (prefers-color-scheme: dark){.m{stroke:${PAPER_HEX}}}</style>`
    : "";
  const mark =
    `<path${adaptive ? ' class="m"' : ""} d="${MARK_PATH}" fill="none" stroke="${color}" stroke-width="${MARK_STROKE}" ` +
    `stroke-linecap="round" stroke-linejoin="round" transform="${MARK_TRANSFORM}"/>`;
  const body = tile
    ? `<rect width="100" height="100" rx="${tile.radius}" fill="${tile.background}"/>` +
      `<g transform="translate(50 50) scale(${tile.scale}) translate(-50 -50)">${mark}</g>`
    : mark;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"${dims}>${style}${body}</svg>`;
}

export function markDataUri(options: MarkSvgOptions): string {
  return `data:image/svg+xml;base64,${Buffer.from(markSvg(options)).toString("base64")}`;
}
