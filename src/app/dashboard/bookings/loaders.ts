import { type ChannelLabel, channelLabel } from "@/lib/analytics/funnel";
import type { BookingTab } from "@/lib/booking/dashboard";
import { PAYMENT_GROUP_LABEL, type PaymentGroup } from "@/lib/booking/payment-state";
import { createClient } from "@/lib/supabase/server";

import { BOOKING_LIST_COLUMNS, type BookingListItem, type BookingsPayFilter, OWED_FILTER } from "./booking-state";
import type { TimelineNotification } from "./booking-timeline";
import { applyBookingFilters, bookingsSource } from "./bookings-query";
import { courtsFromLinks } from "./reschedule-op";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Booking untuk panel `?b=`; null bila bukan uuid, tak ditemukan, atau milik merchant lain. */
export async function loadSelectedBooking(rawId: string | undefined, merchantId: string): Promise<BookingListItem | null> {
  if (!rawId || !UUID_RE.test(rawId)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("bookings")
    .select(BOOKING_LIST_COLUMNS)
    .eq("id", rawId)
    .eq("merchant_id", merchantId)
    .maybeSingle();
  if (error) {
    console.error("[dashboard/bookings] gagal memuat booking terpilih", { merchantId, error });
    return null;
  }
  return (data as unknown as BookingListItem | null) ?? null;
}

/** Asal booking untuk panel; null bila tak ada atribusi. */
export async function loadOrigin(bookingId: string, merchantId: string): Promise<{ label: ChannelLabel; adLinkName: string | null } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("bookings")
    .select("ad_link_id, utm_source, referrer_host")
    .eq("id", bookingId)
    .eq("merchant_id", merchantId)
    .maybeSingle();
  if (error || !data) {
    if (error) console.error("[dashboard/bookings] gagal memuat asal booking", { merchantId, bookingId, error });
    return null;
  }
  let adLinkName: string | null = null;
  let channel: string | null = data.utm_source;
  if (data.ad_link_id) {
    const { data: link } = await supabase
      .from("ad_links")
      .select("name, channel")
      .eq("id", data.ad_link_id)
      .eq("merchant_id", merchantId)
      .maybeSingle();
    adLinkName = link?.name ?? null;
    channel = link?.channel ?? channel;
  }
  if (!channel && !data.referrer_host && !adLinkName) return null;
  return { label: channelLabel(channel), adLinkName };
}

/** Riwayat pesan satu booking; null bila gagal dimuat. */
export async function loadNotifications(bookingId: string, merchantId: string): Promise<TimelineNotification[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notification_log")
    .select("kind, channel, status, created_at")
    .eq("booking_id", bookingId)
    .eq("merchant_id", merchantId)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("[dashboard/bookings] gagal memuat riwayat pesan", { merchantId, bookingId, error });
    return null;
  }
  return data;
}

/** Lapangan aktif yang terkait layanan (untuk memilih lapangan tujuan saat memindah); kosong bila gagal. */
export async function loadServiceCourts(serviceId: string | null, merchantId: string): Promise<{ id: string; name: string }[]> {
  if (!serviceId) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("service_courts")
    .select("courts(id, name, is_active, sort_order)")
    .eq("service_id", serviceId)
    .eq("merchant_id", merchantId);
  if (error) {
    console.error("[dashboard/bookings] gagal memuat lapangan layanan", { merchantId, serviceId, error });
    return [];
  }
  return courtsFromLinks(data ?? []);
}

export type PaymentCounts = Record<"ALL" | BookingsPayFilter, number>;

/** Jumlah per chip filter bayar, dalam tab (SISA lintas tab) dan pencarian yang sama; null bila salah satu query gagal. */
export async function loadPaymentCounts(tab: BookingTab, searchTerm: string, merchantId: string): Promise<PaymentCounts | null> {
  const supabase = await createClient();
  const nowISO = new Date().toISOString();
  const keys = ["ALL", ...(Object.keys(PAYMENT_GROUP_LABEL) as PaymentGroup[]), OWED_FILTER] as const;
  const results = await Promise.all(
    keys.map((key) =>
      applyBookingFilters(
        bookingsSource(supabase, { tab, owed: key === OWED_FILTER, merchantId, nowISO, head: true }),
        { searchTerm, bayar: key === "ALL" || key === OWED_FILTER ? null : key },
      ),
    ),
  );
  if (results.some((r) => r.error)) {
    console.error("[dashboard/bookings] gagal menghitung filter bayar", { merchantId, error: results.find((r) => r.error)?.error });
    return null;
  }
  return Object.fromEntries(keys.map((k, i) => [k, results[i].count ?? 0])) as PaymentCounts;
}
