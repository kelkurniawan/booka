import { codeToIdRange } from "@/lib/booking/booking-code";
import { type PaymentGroup, paymentGroupOrFilter } from "@/lib/booking/payment-state";

type Filterable<Q> = {
  or(filters: string): Q;
  gte(column: string, value: string): Q;
  lte(column: string, value: string): Q;
};

/**
 * Pencarian dan filter bayar daftar booking. Kode booking (6 heksa, dengan atau
 * tanpa BK-) dicari lewat rentang id; selain itu nama atau WhatsApp. Pemanggil
 * tetap wajib memasang `.eq("merchant_id")` sendiri.
 */
export function applyBookingFilters<Q extends Filterable<Q>>(
  query: Q,
  { searchTerm, bayar }: { searchTerm: string; bayar: PaymentGroup | null },
): Q {
  let q = query;
  if (searchTerm) {
    const range = codeToIdRange(searchTerm);
    const pattern = `%${searchTerm}%`;
    const byName = `customer_name.ilike.${pattern},customer_whatsapp.ilike.${pattern}`;
    if (range && /^bk/i.test(searchTerm.trim())) {
      q = q.gte("id", range.gte).lte("id", range.lte);
    } else if (range) {
      // Enam angka/heksa tanpa BK bisa potongan nomor WhatsApp: cari kode ATAU nama/WhatsApp.
      q = q.or(`and(id.gte.${range.gte},id.lte.${range.lte}),${byName}`);
    } else {
      q = q.or(byName);
    }
  }
  if (bayar) q = q.or(paymentGroupOrFilter(bayar));
  return q;
}
