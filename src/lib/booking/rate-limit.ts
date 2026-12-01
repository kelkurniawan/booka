import "server-only";

import { createHash } from "node:crypto";

import { serverEnv } from "@/lib/env/server";

/**
 * Ambil alamat IP pemanggil dari header proxy, untuk dipakai rate limit
 * `POST /api/bookings` (lihat `public.check_booking_rate_limit` di
 * supabase/migrations/20260813120000_harden_booking_abuse.sql).
 *
 * Vercel selalu mengisi `x-forwarded-for` dengan client IP di entri
 * PERTAMA (entri berikutnya, kalau ada, adalah hop proxy internal) --
 * https://vercel.com/docs/edge-network/headers#x-forwarded-for. `x-real-ip`
 * dipakai sebagai fallback untuk lingkungan lain (mis. di belakang proxy
 * lokal docker-compose). Kalau keduanya tidak ada, string kosong
 * dikembalikan -- `check_booking_rate_limit` sendiri sudah menangani ip_hash
 * kosong dengan membiarkan request lewat + mencatat warning, bukan menolak
 * semua orang begitu saja.
 */
export function extractClientIp(headers: Pick<Headers, "get">): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = headers.get("x-real-ip");
  if (realIp) return realIp.trim();

  return "";
}

/**
 * Hash IP sebelum dikirim ke RPC rate limit -- IP mentah pelanggan TIDAK
 * PERNAH boleh dikirim, dicatat log, atau disimpan (lihat komentar tabel
 * `booking_attempts` di migration di atas, yang sengaja hanya menyimpan
 * hash). Garamnya `IP_HASH_SALT` (temuan I5: rotasi kunci enkripsi tidak
 * lagi ikut mengosongkan riwayat batas laju). Bila kosong, jatuh ke
 * `TOKEN_ENCRYPTION_KEY` seperti sebelumnya supaya hash yang sudah tersimpan
 * tetap cocok; dipakai sebagai bahan hash satu-arah (SHA-256), bukan untuk
 * enkripsi, jadi tidak bentrok dengan src/lib/crypto/secret-box.ts.
 *
 * IP kosong (lihat extractClientIp) tetap di-hash apa adanya -- hasilnya
 * konstan untuk semua request tanpa header proxy yang bisa diandalkan, dan
 * `check_booking_rate_limit` yang memutuskan cara menanganinya (lewat cek
 * `p_ip_hash = ''` sebelum insert, bukan `''` yang sudah di-hash).
 */
export function hashClientIp(ip: string): string {
  const { ipHashSalt, tokenEncryptionKey } = serverEnv();
  return createHash("sha256").update(`${ip}:${ipHashSalt ?? tokenEncryptionKey ?? ""}`).digest("hex");
}

/**
 * Sikap saat RPC batas laju gagal (temuan L4), wajib dipilih pemanggil:
 * - "allow" (fail-open): booking, pesan meja, dan analitik. Gangguan tabel
 *   batas laju tidak boleh menghentikan penjualan; constraint dan kuota di
 *   database tetap berlaku.
 * - "deny" (fail-closed): cek voucher dan cek username, yang bisa dipakai
 *   menebak kode rahasia atau username tanpa batas.
 */
export type RateLimitOnError = "allow" | "deny";

/** Hasil RPC batas laju bertipe boolean, ditafsirkan sesuai `onError`. */
export function rateLimitAllows(
  result: { data: boolean | null; error: unknown },
  onError: RateLimitOnError,
  log: { route: string } & Record<string, unknown>,
): boolean {
  if (!result.error) return result.data === true;
  const { route, ...context } = log;
  // Tunggu kunci habis (55P03) berarti banyak request untuk kunci yang sama sedang
  // antre: tanda banjir, bukan gangguan. Selalu ditolak agar tidak jadi jalan pintas.
  if ((result.error as { code?: unknown }).code === "55P03") {
    console.warn(`[${route}] rate limit sibuk (55P03), menolak`, context);
    return false;
  }
  console.error(
    `[${route}] rate limit gagal, ${onError === "allow" ? "melanjutkan (fail-open)" : "menolak (fail-closed)"}`,
    { ...context, error: result.error },
  );
  return onError === "allow";
}
