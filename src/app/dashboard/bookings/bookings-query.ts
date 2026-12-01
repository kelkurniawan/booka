import type { SupabaseClient } from "@supabase/supabase-js";

import { codeToIdRange } from "@/lib/booking/booking-code";
import type { BookingTab } from "@/lib/booking/dashboard";
import { type PaymentGroup, paymentGroupOrFilter } from "@/lib/booking/payment-state";
import type { Database } from "@/types/database";

import { BOOKING_LIST_COLUMNS } from "./booking-state";

/**
 * Sumber baris daftar Booking, merchant_id selalu eksplisit. `owed` (filter SISA)
 * mengabaikan tab dan membaca tabel langsung (RLS) dengan syarat yang persis sama
 * dengan `owed` di analytics_owed; selain itu satu tab lewat RPC bookings_in_tab.
 */
export function bookingsSource(
  supabase: SupabaseClient<Database>,
  { tab, owed, merchantId, nowISO, head = false }: { tab: BookingTab; owed: boolean; merchantId: string; nowISO: string; head?: boolean },
) {
  const opts = { count: "exact", head } as const;
  if (!owed) {
    return supabase.rpc("bookings_in_tab", { p_tab: tab }, opts).select(BOOKING_LIST_COLUMNS).eq("merchant_id", merchantId);
  }
  return supabase
    .from("bookings")
    .select(BOOKING_LIST_COLUMNS, opts)
    .eq("merchant_id", merchantId)
    .in("status", ["PAID", "CONFIRMED"])
    .gt("amount_due_on_site", 0)
    .is("paid_on_site_at", null)
    .is("no_show_at", null)
    .lt("start_datetime", nowISO);
}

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
