// Katalog metode bayar. Urutan dan isi identik dengan public.payment_method_catalog() (SQL).
// Tanpa `server-only`: dipakai klien. Batas min/maks dibaca dari tabel payment_method_limits.
import type { PaymentProvider } from "@/types/database";

export const PAYMENT_METHODS = [
  "qris", "va_bca", "va_bni", "va_bri", "va_mandiri", "va_permata",
  "gopay", "shopeepay", "dana", "ovo", "card", "alfamart", "indomaret",
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type MethodGroup = "QRIS" | "VA" | "EWALLET" | "HOSTED";

/** inline: tampil di halaman Marky; selain itu dibayar di halaman gateway. */
export const METHOD_INFO: Record<PaymentMethod, { label: string; group: MethodGroup; inline: boolean }> = {
  qris: { label: "QRIS", group: "QRIS", inline: true },
  va_bca: { label: "BCA Virtual Account", group: "VA", inline: true },
  va_bni: { label: "BNI Virtual Account", group: "VA", inline: true },
  va_bri: { label: "BRI Virtual Account", group: "VA", inline: true },
  va_mandiri: { label: "Mandiri Virtual Account", group: "VA", inline: true },
  va_permata: { label: "Permata Virtual Account", group: "VA", inline: true },
  gopay: { label: "GoPay", group: "EWALLET", inline: true },
  shopeepay: { label: "ShopeePay", group: "EWALLET", inline: true },
  dana: { label: "DANA", group: "EWALLET", inline: true },
  ovo: { label: "OVO", group: "EWALLET", inline: true },
  card: { label: "Kartu kredit atau debit", group: "HOSTED", inline: false },
  alfamart: { label: "Alfamart", group: "HOSTED", inline: false },
  indomaret: { label: "Indomaret", group: "HOSTED", inline: false },
};

export const PROVIDER_METHODS: Record<PaymentProvider, readonly PaymentMethod[]> = {
  MIDTRANS: PAYMENT_METHODS.filter((m) => m !== "dana" && m !== "ovo"),
  XENDIT: PAYMENT_METHODS.filter((m) => m !== "gopay"),
};

export type MethodLimit = { provider: PaymentProvider; method: string; min_amount: number; max_amount: number };

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === "string" && (PAYMENT_METHODS as readonly string[]).includes(value);
}

export function availableMethods(input: {
  enabled: readonly string[];
  unavailable: readonly string[];
  provider: PaymentProvider | null;
  amount: number;
  limits: readonly MethodLimit[];
}): PaymentMethod[] {
  const { provider, amount } = input;
  if (!provider) return [];
  const inRange = (m: PaymentMethod) => {
    const l = input.limits.find((x) => x.provider === provider && x.method === m);
    return !!l && amount >= l.min_amount && amount <= l.max_amount;
  };
  const result = PAYMENT_METHODS.filter(
    (m) => input.enabled.includes(m) && !input.unavailable.includes(m)
      && PROVIDER_METHODS[provider].includes(m) && inRange(m),
  );
  // Jaring pengaman: merchant tidak pernah kehilangan semua cara bayar. Aturan ini
  // WAJIB identik dengan start_booking_payment (20261204000700_qris_fallback.sql).
  if (result.length === 0 && PROVIDER_METHODS[provider].includes("qris") && inRange("qris")) return ["qris"];
  return result;
}

export function initialMethod(input: { available: readonly PaymentMethod[]; defaultMethod: string | null }): PaymentMethod | null {
  const d = input.defaultMethod;
  if (d && isPaymentMethod(d) && input.available.includes(d)) return d;
  return input.available.length === 1 ? input.available[0] : null;
}
