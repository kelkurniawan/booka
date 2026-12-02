import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { serverEnv } from "@/lib/env/server";
import { ROUTES } from "@/lib/routes";
import type { VisitorLocale } from "@/i18n/locales";
import type { Booking, Database, Invoice, InvoiceSeller } from "@/types/database";

import { bookingInvoiceDoc, type InvoiceBooking, type InvoiceDoc } from "./doc";

/** Kolom booking untuk invoice, eksplisit. `access_token` hanya untuk alamat halaman pesanan. */
export const INVOICE_BOOKING_COLUMNS =
  "id, merchant_id, access_token, locale, status, service_name, service_price, duration_minutes, start_datetime, end_datetime, customer_name, customer_whatsapp, staff_name, party_size, table_label, court_name, voucher_code, discount_amount, amount_due_now, amount_due_on_site, paid_at, paid_on_site_at, paid_on_site_method, payment_reference, created_at" as const;

export type InvoiceBookingRow = InvoiceBooking & Pick<Booking, "merchant_id" | "access_token" | "locale">;

function fail(context: string, error: unknown): never {
  console.error(`[invoice-booking] gagal memuat ${context}`, { error });
  throw new Error("Gagal memuat invoice.");
}

/** Cermin `invoice_seller` di SQL, untuk Tagihan yang belum punya salinan penjual. */
async function sellerFromSettings(client: SupabaseClient<Database>, merchantId: string): Promise<InvoiceSeller> {
  const [cfg, merchant, theme] = await Promise.all([
    client
      .from("merchant_invoice_settings")
      .select("business_name, address, contact, tax_id, footer_note, show_logo")
      .eq("merchant_id", merchantId)
      .maybeSingle(),
    client.from("merchants").select("full_name, username").eq("id", merchantId).maybeSingle(),
    client.from("merchant_themes").select("logo_path").eq("merchant_id", merchantId).maybeSingle(),
  ]);
  if (cfg.error || merchant.error || theme.error) fail("identitas penjual", cfg.error ?? merchant.error ?? theme.error);
  const c = cfg.data;
  return {
    name: c?.business_name ?? merchant.data?.full_name ?? merchant.data?.username ?? "Merchant",
    address: c?.address ?? null,
    contact: c?.contact ?? null,
    tax_id: c?.tax_id ?? null,
    footer_note: c?.footer_note ?? null,
    logo_path: (c?.show_logo ?? true) ? (theme.data?.logo_path ?? null) : null,
  };
}

/**
 * Dokumen invoice booking. Booking yang sudah dibayar tanpa invoice (booking
 * lama) mendapat nomor di sini lewat `issue_booking_invoice` yang idempoten.
 * Mengembalikan null untuk BK103 (bukan milik pemanggil) dan BK104 (batal
 * sebelum dibayar); keduanya jadi 404. `client` admin atau bersesi; setiap
 * query difilter `merchant_id` booking.
 *
 * Bahasa dokumen: bawaan bahasa pelanggan saat memesan (`bookings.locale`, null = id), dipakai
 * dashboard apa pun bahasa merchant. Halaman pelanggan mengirim bahasa pengunjungnya sendiri.
 */
export async function loadBookingInvoiceDoc(
  client: SupabaseClient<Database>,
  booking: InvoiceBookingRow,
  locale: VisitorLocale = booking.locale ?? "id",
): Promise<InvoiceDoc | null> {
  const existing = await client
    .from("invoices")
    .select("*")
    .eq("merchant_id", booking.merchant_id)
    .eq("booking_id", booking.id)
    .maybeSingle();
  if (existing.error) fail("invoice", existing.error);
  let invoice = existing.data as Invoice | null;
  // RPC (mengunci baris booking) hanya untuk booking dibayar yang belum punya invoice, yaitu booking lama.
  if (!invoice && (booking.status === "PAID" || booking.paid_at || booking.paid_on_site_at)) {
    const { data, error } = await client.rpc("issue_booking_invoice", { p_booking_id: booking.id });
    if (error) {
      if (error.code === "BK103") return null;
      fail("invoice", error);
    }
    // RPC mengembalikan baris berisi null semua bila tidak ada yang terbit.
    if (data?.id && data.merchant_id === booking.merchant_id) invoice = data as Invoice;
  }
  const seller = invoice ? invoice.seller : await sellerFromSettings(client, booking.merchant_id);
  return bookingInvoiceDoc({
    booking,
    invoice,
    seller,
    statusUrl: `${serverEnv().appUrl.replace(/\/$/, "")}${ROUTES.bookingStatus(booking.access_token)}`,
    locale,
  });
}
