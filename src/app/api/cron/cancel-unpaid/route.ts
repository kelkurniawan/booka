import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCron } from "@/lib/cron/auth";
import { serverEnv } from "@/lib/env/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/cron/cancel-unpaid
 *
 * Membatalkan booking PENDING yang lewat masa tenggang 5 menit setelah
 * expires_at, dan REQUESTED yang kedaluwarsa, lewat RPC reap_expired_bookings.
 * Vercel mengirim header `Authorization: Bearer $CRON_SECRET` secara otomatis
 * kalau CRON_SECRET di-set sebagai env var project.
 *
 * JADWAL: sekali sehari, 20:00 UTC / 03:00 WIB (lihat vercel.json).
 *
 * Idealnya tiap 5 menit, karena selama booking kedaluwarsa belum dibatalkan
 * slot-nya tetap terkunci dan kuota bulanan merchant tetap terpakai. Tapi
 * paket Vercel Hobby hanya mengizinkan cron sekali sehari — jadwal yang lebih
 * sering membuat deployment DITOLAK sebelum build ("Hobby accounts are limited
 * to daily cron jobs"), bukan sekadar diabaikan.
 *
 * Konsekuensinya: slot booking yang DP-nya tidak dibayar bisa tertahan sampai
 * 24 jam sebelum dibebaskan. Untuk mengembalikannya ke 5 menit, pilih salah
 * satu: naik ke paket Pro, atau panggil endpoint ini dari penjadwal eksternal
 * (pg_cron + pg_net di Supabase, GitHub Actions, cron-job.org) dengan header
 * Authorization yang sama.
 *
 * Membatalkan booking (PENDING -> CANCELLED) otomatis membebaskan:
 *   - slot-nya  (bookings_no_overlap hanya mengunci PENDING/PAID/CONFIRMED/REQUESTED)
 *   - kuota bulanan (dihitung lewat booking_holds_slot, yang mengabaikan CANCELLED)
 * jadi tidak perlu kerja tambahan selain update status. Kode bayar booking yang
 * masih terbuka ikut jadi EXPIRED di RPC yang sama.
 */
export async function GET(request: NextRequest) {
  const env = serverEnv();

  // FAIL CLOSED: tanpa CRON_SECRET terkonfigurasi, tolak semua request.
  if (!isAuthorizedCron(request.headers.get("authorization"), env.cronSecret)) {
    return NextResponse.json({ error: "Tidak diizinkan" }, { status: 401 });
  }

  const supabase = createAdminClient();

  // RPC yang sama dengan pembersih inline (masa tenggang 5 menit, kunci baris
  // berurutan id dengan skip locked): tidak deadlock dengan create_booking (F9).
  const { data, error } = await supabase.rpc("reap_expired_bookings");

  if (error) {
    console.error("[cron/cancel-unpaid] gagal membatalkan booking kedaluwarsa", {
      error,
    });
    return NextResponse.json({ error: "Gagal membatalkan booking" }, { status: 500 });
  }

  const cancelledCount = data ?? 0;
  if (cancelledCount > 0) {
    console.info("[cron/cancel-unpaid] booking kedaluwarsa dibatalkan", { cancelledCount });
  }

  // Cron ini jalan sekali sehari, jadi pemangkasan kejadian funnel cukup di sini tiap run.
  // Gagal memangkas tidak menggagalkan pembatalan di atas.
  const { error: pruneError } = await supabase.rpc("prune_funnel_events");
  if (pruneError) {
    console.error("[cron/cancel-unpaid] gagal memangkas funnel_events", { error: pruneError });
  }

  return NextResponse.json({ cancelledCount });
}
