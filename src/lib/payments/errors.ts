import "server-only";

import type { PaymentProvider } from "@/types/database";

/**
 * Penolakan DEFINITIF gateway pembayaran terhadap sebuah charge QRIS --
 * gateway MENJAWAB dan MENOLAK, bukan gangguan jaringan/timeout.
 *
 * Pembedaan ini penting: insiden produksi yang memicu kelas ini (koneksi
 * Midtrans SANDBOX ACTIVE dengan channel QRIS belum diaktifkan) membalas
 * `status_code 402` setiap kali, tidak akan pernah pulih sendiri --
 * mengulang percobaan tidak ada gunanya. Kegagalan jaringan sebaliknya
 * BISA pulih sendiri di percobaan berikutnya. Kode pemanggil (POST
 * /api/bookings) memakai pembedaan ini untuk (1) memutuskan apakah koneksi
 * `payment_connections` boleh ditandai bermasalah, dan (2) memilih pesan
 * yang jujur ke pelanggan -- lihat brief di
 * .superpowers/sdd/payment-charge-health/brief.md.
 *
 * Dilempar HANYA oleh adapter (src/lib/payments/midtrans.ts,
 * src/lib/payments/xendit.ts) saat:
 *   - HTTP non-2xx dari gateway, ATAU
 *   - (khusus Midtrans) `status_code` di body di luar 200/201 walau HTTP-nya
 *     200, ATAU
 *   - (khusus Midtrans) charge "sukses" tapi tidak membawa QR sama sekali.
 *
 * `providerMessage` HANYA berisi pesan yang SUDAH dirangkai adapter sendiri
 * dari field pesan gateway (mis. `status_message`/`message`) -- bukan body
 * respons mentah, header, maupun kredensial. Field ini yang boleh disimpan
 * ke `payment_connections.last_charge_error` dan ditampilkan ke merchant;
 * TIDAK PERNAH diteruskan ke pelanggan (lihat POST /api/bookings).
 */
export class ChargeRejectedError extends Error {
  readonly provider: PaymentProvider;
  readonly providerMessage: string;
  /** Kode status dari body respons provider, kalau providernya memberi satu. `null` kalau tidak ada. */
  readonly providerStatusCode: string | null;

  constructor(
    provider: PaymentProvider,
    /** Pesan lengkap untuk `.message`/log -- format sudah ditentukan pemanggil supaya tetap konsisten dengan pesan Error biasa yang digantikannya. */
    message: string,
    providerMessage: string,
    providerStatusCode: string | null = null,
  ) {
    super(message);
    this.name = "ChargeRejectedError";
    this.provider = provider;
    this.providerMessage = providerMessage;
    this.providerStatusCode = providerStatusCode;
  }
}

/** Midtrans QRIS menolak kedaluwarsa di bawah 20 detik (https://docs.midtrans.com/reference/other-qris). */
export const MIN_QR_WINDOW_SECONDS = 20;

/**
 * Detik tersisa sampai `expiresAt`, dibulatkan ke bawah. Kurang dari minimum
 * melempar Error biasa, bukan ChargeRejectedError: tenggat yang terlalu dekat
 * bukan salah konfigurasi merchant, jadi koneksinya tidak boleh ditandai
 * bermasalah lewat recordChargeRejection.
 */
export function qrWindowSeconds(expiresAt: string, nowMs: number): number {
  const seconds = Math.floor((Date.parse(expiresAt) - nowMs) / 1000);
  if (!(seconds >= MIN_QR_WINDOW_SECONDS)) {
    throw new Error(`Batas bayar terlalu dekat untuk membuat QR (${seconds} detik tersisa)`);
  }
  return seconds;
}

/**
 * Gateway menolak karena kanal pembayaran belum aktif di akun merchant
 * (Midtrans: status_code 402 / "not activated"; Xendit: INVALID_MERCHANT_SETTINGS, CHANNEL_NOT_ACTIVATED,
 * ACCOUNT_NOT_ACTIVATED). CHANNEL_UNAVAILABLE (503) sengaja tidak dihitung: gangguan sementara, bukan kanal mati.
 */
export function isChannelInactive(error: unknown): boolean {
  if (!(error instanceof ChargeRejectedError)) return false;
  if (error.provider === "MIDTRANS") {
    return error.providerStatusCode === "402" || /not activated/i.test(error.providerMessage);
  }
  return /^(INVALID_MERCHANT_SETTINGS|CHANNEL_NOT_ACTIVATED|ACCOUNT_NOT_ACTIVATED)$/.test(error.providerStatusCode ?? "");
}
