// Permintaan jaringan alur booking. Murni (tanpa React), supaya bentuk body bisa diuji.

import type { VisitorLocale } from "@/i18n/locales";
import type { CheckVoucherResult } from "@/lib/booking/voucher";

export type CheckoutSubmitPayload = {
  username: string;
  serviceId: string;
  staffId: string | null;
  startUtc: string;
  customer_name: string;
  customer_whatsapp: string;
  voucherCode: string | null;
  sessionId?: string;
  attribution?: unknown;
  partySize: number | null;
  areaId: string | null;
  tableId: string | null;
  courtId: string | null;
  durationMinutes: number | null;
  customerNote: string | null;
  /** Bahasa halaman saat memesan; server menyimpannya untuk notifikasi pelanggan. */
  locale: VisitorLocale;
};

/**
 * Galat dari server; `code` dipakai alur reservasi untuk memilih langkah yang dibuka lagi.
 * `answered`: route menjawab dengan pesan galat, jadi tidak ada booking aktif di balik kunci idempotennya.
 */
export class CheckoutError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
    readonly answered: boolean,
  ) {
    super(message);
  }
}

/** Respons sukses `POST /api/bookings` -- lihat src/app/api/bookings/route.ts. */
export type CheckoutResult = {
  bookingId: string;
  payment_url: string;
  expires_at: string;
  bookingUrl: string;
  pixelEventId: string;
  value: number;
};

type CheckoutErrorBody = { error?: string; code?: string; issues?: unknown };

/** Galat cek voucher: pesan dalam bahasa pengunjung plus kode stabil (BK050, ...) dari rute. */
export class VoucherCheckError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

/**
 * `POST /api/bookings`. `merchantId` sengaja tidak dikirim: route resolve
 * sendiri lewat `username`. Melempar `Error` berisi pesan yang sudah dipetakan
 * server, atau `fallbackMessage` bila server tidak menjawab dengan pesan.
 */
export async function submitCheckout(
  payload: CheckoutSubmitPayload,
  idempotencyKey: string,
  fallbackMessage: string,
): Promise<CheckoutResult> {
  const response = await fetch("/api/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(payload),
  });

  const body: unknown = await response.json().catch(() => null);

  if (
    !response.ok ||
    !body ||
    typeof body !== "object" ||
    !("bookingId" in body)
  ) {
    const message =
      body && typeof body === "object" && "error" in body
        ? ((body as CheckoutErrorBody).error ?? null)
        : null;
    const code =
      body && typeof body === "object" && "code" in body
        ? (body as CheckoutErrorBody).code
        : undefined;
    throw new CheckoutError(message ?? fallbackMessage, code, message !== null);
  }

  return body as CheckoutResult;
}

/**
 * `POST /api/vouchers/check`. Melempar `Error` berisi pesan dari server,
 * tinggal ditampilkan di bawah kolom kode.
 */
export async function checkVoucherCode(
  username: string,
  serviceId: string,
  code: string,
  // Sewa lapangan: jam mulai dan lama main supaya pratinjau memakai total sewa.
  court: { startUtc: string; durationMinutes: number } | undefined,
  fallbackMessage: string,
): Promise<CheckVoucherResult> {
  const response = await fetch("/api/vouchers/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, serviceId, code, ...court }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (
    !response.ok ||
    !body ||
    typeof body !== "object" ||
    !("discount" in body)
  ) {
    const failed = body && typeof body === "object" ? (body as CheckoutErrorBody) : null;
    throw new VoucherCheckError(failed?.error ?? fallbackMessage, failed?.code);
  }
  return body as CheckVoucherResult;
}
