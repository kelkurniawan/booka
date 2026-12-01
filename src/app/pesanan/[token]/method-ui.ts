// Teks tampilan metode bayar di /pesanan (papan desain docs/design/pembayaran/Main.dc.html).
import type { MethodGroup, PaymentMethod } from "@/lib/payments/methods";

export const METHOD_SHORT: Record<PaymentMethod, string> = {
  qris: "QRIS",
  va_bca: "BCA",
  va_bni: "BNI",
  va_bri: "BRI",
  va_mandiri: "MDR",
  va_permata: "PMT",
  gopay: "GoPay",
  shopeepay: "SPay",
  dana: "DANA",
  ovo: "OVO",
  card: "KARTU",
  alfamart: "ALFA",
  indomaret: "INDO",
};

export const METHOD_SUB: Record<PaymentMethod, string> = {
  qris: "Semua e-wallet dan m-banking",
  va_bca: "Dicek otomatis",
  va_bni: "Dicek otomatis",
  va_bri: "Dicek otomatis",
  va_mandiri: "Dicek otomatis",
  va_permata: "Dicek otomatis",
  gopay: "Buka aplikasi GoPay",
  shopeepay: "Buka aplikasi Shopee",
  dana: "Buka aplikasi DANA",
  ovo: "Buka aplikasi OVO",
  card: "Visa, Mastercard, JCB",
  alfamart: "Bayar tunai di kasir",
  indomaret: "Bayar tunai di kasir",
};

/** Urutan dan judul kelompok pada daftar metode. */
export const GROUP_TITLES: { group: MethodGroup; title: string }[] = [
  { group: "QRIS", title: "QRIS" },
  { group: "VA", title: "Transfer Virtual Account" },
  { group: "EWALLET", title: "Dompet digital" },
  { group: "HOSTED", title: "Kartu dan gerai" },
];

/** Hanya skema yang aman dibuka dari tautan gateway; `javascript:` dan sejenisnya ditolak. */
export function isSafeLink(url: string | null | undefined, opts: { webOnly?: boolean } = {}): url is string {
  if (!url) return false;
  if (opts.webOnly) return /^https?:\/\//i.test(url);
  return /^[a-z][a-z0-9+.-]*:/i.test(url) && !/^(javascript|data|vbscript|file):/i.test(url);
}

/**
 * QRIS dibuat otomatis saat panel dipasang hanya untuk booking biasa yang
 * belum punya kode. Permintaan yang disetujui (REQUEST) menunggu ketukan
 * "Bayar": membuat kode memendekkan masa tahan booking.
 */
export function shouldAutoStartQris(methods: PaymentMethod[], hasCode: boolean, paymentMode: string): boolean {
  return methods.length === 1 && methods[0] === "qris" && !hasCode && paymentMode !== "REQUEST";
}
