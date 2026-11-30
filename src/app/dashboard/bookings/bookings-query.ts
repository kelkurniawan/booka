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
    if (range) {
      q = q.gte("id", range.gte).lte("id", range.lte);
    } else {
      const pattern = `%${searchTerm}%`;
      q = q.or(`customer_name.ilike.${pattern},customer_whatsapp.ilike.${pattern}`);
    }
  }
  if (bayar) q = q.or(paymentGroupOrFilter(bayar));
  return q;
}
