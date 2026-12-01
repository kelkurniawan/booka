/**
 * Tipe & konstanta bersama untuk /dashboard/bookings, dipisah dari
 * actions.ts karena file bertanda "use server" hanya boleh mengekspor async
 * function -- setiap export lain, termasuk konstanta biasa, membuat Next.js
 * melempar "A 'use server' file can only export async functions" (lihat
 * catatan yang sama di service-state.ts).
 */

import { type BookingTab, tabParam } from "@/lib/booking/dashboard";
import { REQUEST_EXPIRY_REASON } from "@/lib/booking/payment-mode";
import { PAYMENT_GROUP_LABEL, type PaymentGroup } from "@/lib/booking/payment-state";
import { ROUTES } from "@/lib/routes";
import type { Booking, BookingStatus } from "@/types/database";

/**
 * Baris booking yang aman ditampilkan di dashboard merchant: TANPA
 * access_token (rahasia, dipakai /pesanan/[token] -- jangan pernah SELECT di
 * halaman ini), TANPA payment_url (payload QRIS mentah, tidak berguna bagi
 * merchant), TANPA merchant_id (tidak pernah dirender), dan TANPA updated_at
 * (kolom housekeeping trigger, tidak dipakai UI mana pun di sini -- kalau
 * suatu saat dibutuhkan, tambahkan ke sini DAN ke BOOKING_LIST_COLUMNS_ARRAY
 * di bawah sekaligus).
 */
export type BookingListItem = Omit<
  Booking,
  | "merchant_id"
  | "access_token"
  | "payment_url"
  | "updated_at"
  // Atribusi funnel belum di-SELECT daftar booking.
  | "session_id"
  | "ad_link_id"
  | "utm_source"
  | "utm_medium"
  | "utm_campaign"
  | "referrer_host"
  | "pixel_event_id"
  // Kolom metode bayar belum di-SELECT daftar booking.
  | "payment_method"
  // Hanya untuk replay create_booking, tidak ditampilkan.
  | "idempotency_key"
>;

/**
 * Kolom yang benar-benar di-SELECT untuk BookingListItem di page.tsx --
 * SENGAJA bukan "*", supaya access_token tidak pernah ikut terbaca ke
 * memori Server Component ini, apalagi diteruskan ke client component.
 *
 * HARUS berupa string literal, bukan hasil `Array.prototype.join` (tipe
 * baliknya melebar jadi `string` biasa, bukan literal) -- supabase-js
 * menurunkan tipe baris hasil query dari TIPE LITERAL teks `.select()` di
 * page.tsx, jadi begitu literalnya hilang, tipe hasil query jadi generik dan
 * `as BookingListItem[]` di page.tsx berhenti benar-benar diperiksa
 * compiler.
 */
export const BOOKING_LIST_COLUMNS =
  "id, service_id, service_name, service_price, duration_minutes, start_datetime, end_datetime, customer_name, customer_whatsapp, status, payment_provider, payment_reference, paid_at, cancelled_at, cancel_reason, expires_at, staff_id, staff_name, created_at, payment_mode, amount_due_now, amount_due_on_site, paid_on_site_at, paid_on_site_method, attended_at, no_show_at, source, merchant_reschedule_count, voucher_code, discount_amount, party_size, table_label, customer_note, court_id, court_name, late_paid_at";

/**
 * Representasi array bertipe dari BOOKING_LIST_COLUMNS di atas -- typo atau
 * nama kolom yang sudah tidak ada di BookingListItem (mis. karena field-nya
 * baru saja di-Omit, seperti updated_at) langsung jadi error compile-time
 * di sini, bukan diam-diam lolos seperti pada string mentah.
 *
 * Isinya WAJIB sama persis dengan BOOKING_LIST_COLUMNS (string literal di
 * atas tidak bisa diturunkan otomatis dari array ini tanpa kehilangan sifat
 * literal-nya -- lihat komentar di atas) -- kesamaan keduanya, DUA ARAH
 * (tidak ada kolom yang cuma ada di satu sisi), diverifikasi test di
 * booking-state.test.ts, dijalankan tiap `npm run check`.
 */
export const BOOKING_LIST_COLUMN_LIST: readonly (keyof BookingListItem)[] = [
  "id",
  "service_id",
  "service_name",
  "service_price",
  "duration_minutes",
  "start_datetime",
  "end_datetime",
  "customer_name",
  "customer_whatsapp",
  "status",
  "payment_provider",
  "payment_reference",
  "paid_at",
  "cancelled_at",
  "cancel_reason",
  "expires_at",
  "staff_id",
  "staff_name",
  "created_at",
  "payment_mode",
  "amount_due_now",
  "amount_due_on_site",
  "paid_on_site_at",
  "paid_on_site_method",
  "attended_at",
  "no_show_at",
  "source",
  "merchant_reschedule_count",
  "voucher_code",
  "discount_amount",
  "party_size",
  "table_label",
  "customer_note",
  "court_id",
  "court_name",
  "late_paid_at",
];

/** `warning`: aksi berhasil, tetapi ada hal yang perlu diketahui merchant (ditampilkan sebagai toast). */
export type CancelBookingResult = { ok: boolean; message?: string; warning?: string };

/**
 * Uang masuk setelah booking batal, atau pembayaran kedua pada booking yang
 * sudah lunas: merchant wajib mengembalikan dana. null bila tidak ada tanda.
 */
export function refundNotice(b: Pick<BookingListItem, "status" | "late_paid_at">): { label: string; text: string } | null {
  if (!b.late_paid_at) return null;
  if (b.status === "CANCELLED") return { label: "Kembalikan dana", text: "Dibayar setelah dibatalkan, kembalikan dana" };
  if (b.status === "PAID" || b.status === "CONFIRMED") {
    return { label: "Kembalikan dana", text: "Dibayar dua kali, kembalikan satu pembayaran" };
  }
  return null;
}

/** Pesan cancel_reason yang ditulis saat merchant membatalkan booking secara
 * manual lewat cancelBooking -- dibedakan dari pesan cron
 * (EXPIRY_CANCEL_REASON di bawah) supaya merchant tahu ini keputusan
 * mereka sendiri, bukan otomatis. */
export const MERCHANT_CANCEL_REASON = "Dibatalkan oleh merchant";

/**
 * Pesan cancel_reason yang ditulis cron /api/cron/cancel-unpaid saat
 * membatalkan booking PENDING yang kedaluwarsa -- SATU sumber kebenaran,
 * diimpor persis di sini (dipakai getDisplayStatus di bawah) dan di
 * src/app/api/cron/cancel-unpaid/route.ts, supaya string literalnya tidak
 * bisa diam-diam berbeda antara kedua tempat kalau salah satu diubah.
 */
export const EXPIRY_CANCEL_REASON = "DP tidak dibayar dalam batas waktu";

/**
 * Status yang ditampilkan ke merchant -- PENDING yang expires_at-nya sudah
 * lewat ditampilkan "Kedaluwarsa", bukan "Menunggu pembayaran": cron baru
 * membatalkannya beberapa saat kemudian (lihat src/app/api/cron/cancel-unpaid),
 * dan merchant tidak boleh mengira slot itu masih hidup di antara waktu itu.
 *
 * Begitu cron benar-benar jalan, baris yang sama berubah status jadi
 * CANCELLED di database -- tanpa penanganan lebih lanjut, tampilannya akan
 * "flip" dari "Kedaluwarsa" ke "Dibatalkan" semata-mata karena timing cron,
 * padahal fakta sebenarnya (DP tidak pernah dibayar) tidak berubah. Baris
 * CANCELLED yang cancel_reason-nya persis EXPIRY_CANCEL_REASON karena itu
 * tetap ditampilkan "Kedaluwarsa", supaya merchant melihat presentasi yang
 * konsisten tidak peduli cron sudah sempat jalan atau belum.
 */
export type DisplayStatus = BookingStatus | "EXPIRED";

export function getDisplayStatus(
  booking: Pick<BookingListItem, "status" | "expires_at" | "cancel_reason">,
  /**
   * Instant referensi "sekarang", WAJIB dihitung di server dan diteruskan
   * turun -- bukan dibaca lewat Date.now() di sini. Fungsi ini dipanggil
   * dari body render bookings-table.tsx/booking-detail-dialog.tsx, yang
   * SSR (dirender di server dulu, lalu di-hydrate di klien); memanggil
   * Date.now() langsung di jalur itu membuat hasil SSR dan hydration bisa
   * berbeda (aturan react-hooks/purity yang sama dengan yang dipatuhi di
   * getBookingPageData src/app/pesanan/[token]/page.tsx).
   */
  nowMs: number,
): DisplayStatus {
  if (
    booking.status === "CANCELLED" &&
    (booking.cancel_reason === EXPIRY_CANCEL_REASON ||
      booking.cancel_reason === REQUEST_EXPIRY_REASON)
  ) {
    return "EXPIRED";
  }
  if (
    (booking.status === "PENDING" || booking.status === "REQUESTED") && new Date(booking.expires_at).getTime() < nowMs
  ) {
    return "EXPIRED";
  }
  return booking.status;
}

/** Satu sumber kebenaran label + varian Badge per status tampilan, dipakai
 * bookings-table.tsx dan booking-detail-dialog.tsx supaya keduanya tidak
 * bisa diam-diam berbeda.
 *
 * badgeVariant urut dari tingkat keparahan: EXPIRED masih sementara (cron
 * belum tentu jalan, baris ini bisa saja masih dibayar tepat sebelum cron
 * membatalkannya) jadi "outline" (muted) -- CANCELLED sudah final (baik
 * dibatalkan merchant maupun cron) jadi "destructive" (merah), supaya baris
 * yang statusnya sudah benar-benar selesai tidak kalah mencolok dari baris
 * yang cuma "akan segera" dibatalkan. */
export const STATUS_META: Record<
  DisplayStatus,
  { label: string; badgeVariant: "default" | "secondary" | "destructive" | "outline" }
> = {
  PENDING: { label: "Menunggu pembayaran", badgeVariant: "secondary" },
  PAID: { label: "Dibayar", badgeVariant: "default" },
  CONFIRMED: { label: "Terkonfirmasi", badgeVariant: "default" },
  REQUESTED: { label: "Perlu persetujuan", badgeVariant: "secondary" },
  CANCELLED: { label: "Dibatalkan", badgeVariant: "destructive" },
  EXPIRED: { label: "Kedaluwarsa", badgeVariant: "outline" },
};

export const PROVIDER_LABELS: Record<string, string> = {
  MIDTRANS: "Midtrans",
  XENDIT: "Xendit",
};

// --- Paginasi (dipakai page.tsx DAN bookings-list.tsx) ----------------------

/** Pilihan ukuran halaman yang valid untuk pemilih di DataTablePagination. */
export const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;
export const DEFAULT_PAGE_SIZE = 20;

/** Bangun URL halaman Booking dari nilai yang SUDAH divalidasi -- dipakai
 * tab, paginasi, redirect "halaman di luar jangkauan", dan tautan baris
 * (`b` = booking yang panelnya terbuka). Param bernilai default dihilangkan. */
export function buildBookingsHref(params: {
  tab: BookingTab;
  q: string;
  page: number;
  size: number;
  b?: string | null;
  bayar?: BookingsPayFilter | null;
}): string {
  const usp = new URLSearchParams();
  // SISA lintas tab: tab di URL hanya akan menyesatkan.
  if (params.tab !== "UPCOMING" && params.bayar !== OWED_FILTER) usp.set("tab", tabParam(params.tab));
  if (params.q) usp.set("q", params.q);
  if (params.page > 1) usp.set("page", String(params.page));
  if (params.size !== DEFAULT_PAGE_SIZE) usp.set("size", String(params.size));
  if (params.bayar) usp.set("bayar", params.bayar);
  if (params.b) usp.set("b", params.b);
  const qs = usp.toString();
  return qs ? `${ROUTES.bookings}?${qs}` : ROUTES.bookings;
}

/**
 * Filter Booking lintas tab: sisa di tempat yang jadwalnya sudah lewat dan belum
 * ditagih, persis `owed` di analytics_owed. Bukan kelompok paymentState karena
 * memotong DP dan Belum bayar, dan bukan tab karena baris yang sama pindah dari
 * Perlu tindakan ke Riwayat setelah 7 hari.
 */
export const OWED_FILTER = "SISA";
export const OWED_FILTER_LABEL = "Sisa belum ditagih";
export type BookingsPayFilter = PaymentGroup | typeof OWED_FILTER;

/** Nilai `?bayar=` halaman Booking: empat kelompok atau SISA. */
export function parseBookingsPayFilter(raw: string | undefined): BookingsPayFilter | null {
  return raw === OWED_FILTER ? OWED_FILTER : parsePaymentFilter(raw);
}

/** Nilai `?bayar=` yang sah; selain empat kelompok dianggap tanpa filter (dipakai juga Jadwal). */
export function parsePaymentFilter(raw: string | undefined): PaymentGroup | null {
  return raw !== undefined && Object.hasOwn(PAYMENT_GROUP_LABEL, raw) ? (raw as PaymentGroup) : null;
}
