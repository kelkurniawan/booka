/**
 * Hitungan pajak pesanan meja. WAJIB identik dengan `order_tax` di SQL
 * (20261130000300); tabel kasusnya sama dengan 99_verify.sql bagian 88.
 */
export type TaxConfig = { name: string; rate: number; inclusive: boolean };

export type OrderTotals = { tax: number; total: number };

export function orderTotals(subtotal: number, tax: TaxConfig | null): OrderTotals {
  if (!tax) return { tax: 0, total: subtotal };
  // Tarif maksimal dua desimal: hitung dalam seperseratus persen supaya
  // pembulatan setengah ke atas tidak terganggu galat floating point.
  const rate = Math.round(tax.rate * 100);
  if (tax.inclusive) {
    const base = Math.floor((subtotal * 10000 * 2 + (10000 + rate)) / (2 * (10000 + rate)));
    return { tax: subtotal - base, total: subtotal };
  }
  const added = Math.floor((subtotal * rate + 5000) / 10000);
  return { tax: added, total: subtotal + added };
}

/** Konfigurasi pajak dari baris merchant_settings; null bila pajak mati. */
export function taxFromSettings(row: {
  order_tax_enabled: boolean;
  order_tax_name: string;
  order_tax_rate: number | string | null;
  order_tax_inclusive: boolean;
}): TaxConfig | null {
  if (!row.order_tax_enabled || row.order_tax_rate === null) return null;
  return { name: row.order_tax_name, rate: Number(row.order_tax_rate), inclusive: row.order_tax_inclusive };
}

/** "PB1 10%" atau "Termasuk PB1 10%"; bahasa en memakai awalan dan format angka sendiri. */
export function taxLabel(
  name: string,
  rate: number | string,
  inclusive: boolean,
  locale: "id" | "en" = "id",
  including = "Termasuk",
): string {
  const label = `${name} ${Number(rate).toLocaleString(locale === "en" ? "en-US" : "id-ID")}%`;
  return inclusive ? `${including} ${label}` : label;
}
