import type { ServicesT } from "./duration";

/**
 * Pemetaan kode error Postgres pada simpan layanan sewa ke pesan per bahasa (katalog
 * `services.errors.court`). Teks mentah Postgres tidak pernah diteruskan ke klien. Daftar di
 * docs/ERROR-CODES.md.
 */
const KNOWN_CODES = ["23P01", "42501", "22023", "23514", "23503", "23505", "P0001"] as const;
type KnownCode = (typeof KNOWN_CODES)[number];

const isKnown = (code: string | undefined): code is KnownCode =>
  (KNOWN_CODES as readonly (string | undefined)[]).includes(code);

export function mapCourtError(code: string | undefined, t: ServicesT): string {
  return isKnown(code) ? t(`errors.court.${code}`) : t("errors.court.generic");
}
