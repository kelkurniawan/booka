// Tampilan metode bayar di /pesanan (papan desain docs/design/pembayaran/Main.dc.html). Teksnya di
// katalog `order.method`; nama merek dan bank di sini tidak diterjemahkan.
import { METHOD_INFO, type MethodGroup, type PaymentMethod } from "@/lib/payments/methods";

/** Cukup t() namespace `order` untuk dua kunci kartu. */
type CardT = (key: "method.cardName" | "method.cardShort") => string;

/** Nama metode untuk pelanggan; hanya kartu yang diterjemahkan, sisanya nama merek. */
export const methodName = (t: CardT, m: PaymentMethod) => (m === "card" ? t("method.cardName") : METHOD_INFO[m].label);

export const methodShort = (t: CardT, m: PaymentMethod) => (m === "card" ? t("method.cardShort") : METHOD_SHORT[m]);

/** Singkatan di chip metode; kartu tidak di sini karena diterjemahkan (`order.method.cardShort`). */
export const METHOD_SHORT: Record<Exclude<PaymentMethod, "card">, string> = {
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
  alfamart: "ALFA",
  indomaret: "INDO",
};

/** Urutan kelompok pada daftar metode; judulnya `order.method.group.<kelompok>`. */
export const GROUP_ORDER: MethodGroup[] = ["QRIS", "VA", "EWALLET", "HOSTED"];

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
