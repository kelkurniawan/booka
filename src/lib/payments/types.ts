import type { PaymentEnvironment, PaymentProvider } from "@/types/database";

import type { PaymentMethod } from "./methods";

/**
 * Parameter membuat charge QRIS baru. `environment` dan `credential` wajib
 * berasal dari baris `payment_connections`/`payment_credentials` milik
 * merchant yang benar (lihat `loadMerchantCredential` di ./credentials.ts) —
 * adapter di sini tidak tahu apa-apa soal merchant, ia hanya memanggil API
 * provider dengan apa yang diberikan.
 */
export type QrisChargeParams = {
  /** ID unik dari sisi Marky (biasanya `bookings.id`) — jadi order_id/reference_id di provider. */
  orderId: string;
  /** Nominal dalam Rupiah, bilangan bulat (tanpa desimal). */
  amount: number;
  /**
   * SANDBOX atau PRODUCTION — WAJIB diambil dari kolom `environment` baris
   * koneksi merchant, bukan dari env var proses. Lihat docs/DECISIONS.md
   * bagian 3: kalau keduanya berbeda, kolom per-baris yang menang.
   */
  environment: PaymentEnvironment;
  /** Server Key (Midtrans) / Secret Key (Xendit) merchant, plaintext, sudah didekripsi pemanggil. */
  credential: string;
  /**
   * Batas bayar booking (`bookings.expires_at`, ISO 8601). QR berakhir paling
   * lambat saat itu, supaya pelanggan tidak bisa membayar booking yang sudah
   * dibatalkan cron (temuan L3). Tanpa ini Xendit memakai 48 jam.
   */
  expiresAt: string;
  /**
   * URL webhook Marky untuk transaksi ini (lihat webhook-url.ts). Midtrans
   * mengirimnya sebagai header X-Override-Notification sehingga merchant tidak
   * wajib mengisi Payment Notification URL sendiri. Xendit mengabaikannya:
   * webhook QR Xendit hanya bisa diatur di dashboard merchant.
   */
  notificationUrl?: string;
};

/** Hasil charge QRIS, sudah dinormalisasi lintas provider. */
export type QrisCharge = {
  provider: PaymentProvider;
  /** ID transaksi dari sisi provider. */
  transactionId: string;
  orderId: string;
  /** String QR mentah — dirender jadi gambar QR di sisi klien (Task 7/8). */
  qrString: string;
  /** Waktu QR kedaluwarsa kalau providernya memberi tahu. */
  expiresAt: string | null;
};

/**
 * Parameter memverifikasi signature webhook. `credential`/`webhookToken`
 * wajib diberikan eksplisit oleh pemanggil (bukan dibaca ulang oleh adapter
 * dari DB) supaya adapter tetap murni: tidak menyentuh Supabase sama sekali.
 *
 * Keduanya dikirim TERPISAH karena artinya beda per provider (lihat
 * supabase/migrations/20260813120100_webhook_token_credential.sql): Midtrans
 * memverifikasi lewat signature yang dihitung dari Server Key (`credential`),
 * sedangkan Xendit membandingkan header `x-callback-token` terhadap token
 * webhook TERSENDIRI (`webhookToken`) yang bukan turunan Secret Key.
 */
export type VerifyWebhookSignatureParams = {
  /** Body webhook, sudah di-parse JSON. */
  body: Record<string, unknown>;
  /** Header request webhook. Key TIDAK case-sensitive secara jaminan — pemanggil sebaiknya kirim lower-case. */
  headers: Record<string, string>;
  /** Server Key (Midtrans) / Secret Key (Xendit) merchant, plaintext. */
  credential: string;
  /** Token verifikasi webhook merchant, plaintext. `null` kalau belum diisi. Dipakai Xendit; diabaikan Midtrans. */
  webhookToken: string | null;
};

/** Halaman bayar milik gateway (Midtrans Snap, Xendit Invoice): semua kanal yang aktif di akun merchant. */
export type CheckoutParams = {
  /** order_id (Midtrans) / external_id (Xendit). Maksimal 50 karakter, sekali pakai. */
  reference: string;
  amount: number;
  environment: PaymentEnvironment;
  credential: string;
  description: string;
  /** Tujuan setelah tamu selesai membayar. */
  returnUrl: string;
  expiresInSeconds: number;
  /** Sama dengan QrisChargeParams.notificationUrl; hanya Midtrans. */
  notificationUrl?: string;
};

export type Checkout = { checkoutUrl: string; transactionId: string | null };

/** Cara pelanggan membayar, sudah dinormalisasi lintas provider. */
export type PaymentDisplay =
  | { kind: "qr"; qrString: string }
  | { kind: "va"; bank: string; number: string; billerCode?: string }
  | { kind: "wallet"; deeplink: string | null; qrString: string | null; pushedTo?: string }
  | { kind: "redirect"; url: string };

export type ChargeParams = {
  /** order_id (Midtrans) / reference (Xendit), sekali pakai. */
  reference: string;
  method: PaymentMethod;
  amount: number;
  environment: PaymentEnvironment;
  credential: string;
  /** Batas bayar (ISO 8601). */
  expiresAt: string;
  notificationUrl?: string;
  returnUrl: string;
  customerName: string;
  customerPhone: string;
  description: string;
};

export type Charge = {
  provider: PaymentProvider;
  reference: string;
  transactionId: string | null;
  display: PaymentDisplay;
};

export type CancelParams = {
  reference: string;
  transactionId: string | null;
  method: PaymentMethod;
  environment: PaymentEnvironment;
  credential: string;
};

export interface PaymentProviderAdapter {
  createCharge(params: ChargeParams): Promise<Charge>;
  /** Melempar pada gangguan jaringan atau 5xx. */
  cancelCharge(params: CancelParams): Promise<"CANCELLED" | "UNSUPPORTED">;
  createCheckout(params: CheckoutParams): Promise<Checkout>;
  readonly provider: PaymentProvider;
  createQrisCharge(params: QrisChargeParams): Promise<QrisCharge>;
  verifyWebhookSignature(params: VerifyWebhookSignatureParams): boolean;
}
