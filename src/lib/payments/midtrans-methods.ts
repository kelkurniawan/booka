import "server-only";

import { ChargeRejectedError, qrWindowSeconds } from "./errors";
import { METHOD_INFO, type PaymentMethod } from "./methods";
import type { ChargeParams, PaymentDisplay } from "./types";

/**
 * `custom_expiry` Core API (https://docs.midtrans.com/docs/coreapi-advanced-features):
 * order_time WIB "YYYY-MM-DD HH:MM:SS +0700" dibulatkan ke bawah, durasi detik
 * dibulatkan ke bawah, jadi QR berakhir paling lambat pada `expiresAt`.
 * Melempar bila sisa waktu di bawah minimum gateway (lihat qrWindowSeconds).
 */
export function midtransCustomExpiry(expiresAt: string, nowMs = Date.now()) {
  const wib = new Date(nowMs + 7 * 3_600_000).toISOString().replace("T", " ").slice(0, 19);
  return {
    order_time: `${wib} +0700`,
    expiry_duration: qrWindowSeconds(expiresAt, nowMs),
    unit: "second",
  };
}

/** Metode yang dibayar di halaman Snap (bukan Core API). */
export function isSnapMethod(method: PaymentMethod): boolean {
  return !METHOD_INFO[method].inline;
}

const SNAP_PAYMENT: Partial<Record<PaymentMethod, string>> = {
  card: "credit_card",
  alfamart: "alfamart",
  indomaret: "indomaret",
};

const VA_BANK: Partial<Record<PaymentMethod, string>> = { va_bca: "bca", va_bni: "bni", va_bri: "bri" };

/** Menit Snap dibulatkan ke BAWAH (minimal 1) supaya halaman tidak hidup melewati `expiresAt`. */
export function snapMinutes(expiresAt: string, nowMs: number): number {
  return Math.max(1, Math.floor((Date.parse(expiresAt) - nowMs) / 60_000));
}

/**
 * Body charge per metode.
 * Core API bank transfer / echannel / permata:
 *   https://docs.midtrans.com/docs/coreapi-core-api-bank-transfer-integration
 * Core API GoPay dan ShopeePay: https://docs.midtrans.com/docs/coreapi-e-money-integration
 *   dan https://docs.midtrans.com/reference/shopeepay-1
 * custom_expiry: https://docs.midtrans.com/docs/coreapi-advanced-features
 * Snap `enabled_payments`/`expiry`/`page_expiry`: https://docs.midtrans.com/reference/sample-response
 *   (Snap) dan https://docs.midtrans.com/docs/snap-snap-integration-guide
 * `qris` tidak lewat sini: memakai createQrisCharge yang sudah ada.
 */
export function midtransChargeBody(params: ChargeParams, nowMs: number): Record<string, unknown> {
  const { method } = params;
  const base = {
    transaction_details: { order_id: params.reference, gross_amount: params.amount },
    customer_details: { first_name: params.customerName, phone: params.customerPhone },
  };

  const snapPayment = SNAP_PAYMENT[method];
  if (snapPayment) {
    const minutes = snapMinutes(params.expiresAt, nowMs);
    return {
      ...base,
      enabled_payments: [snapPayment],
      expiry: { unit: "minutes", duration: minutes },
      page_expiry: { unit: "minutes", duration: minutes },
      callbacks: { finish: params.returnUrl },
    };
  }

  const expiry = { custom_expiry: midtransCustomExpiry(params.expiresAt, nowMs) };
  const bank = VA_BANK[method];
  if (bank) return { payment_type: "bank_transfer", ...base, bank_transfer: { bank }, ...expiry };

  switch (method) {
    case "va_permata":
      return { payment_type: "permata", ...base, ...expiry };
    case "va_mandiri":
      // Batas Mandiri: bill_info1 10 karakter, bill_info2 30 karakter.
      return {
        payment_type: "echannel",
        ...base,
        echannel: { bill_info1: "Bayar:", bill_info2: params.description.slice(0, 30) },
        ...expiry,
      };
    case "gopay":
      return {
        payment_type: "gopay",
        ...base,
        gopay: { enable_callback: true, callback_url: params.returnUrl },
        ...expiry,
      };
    case "shopeepay":
      return { payment_type: "shopeepay", ...base, shopeepay: { callback_url: params.returnUrl }, ...expiry };
    default:
      throw new Error(`Metode ${method} tidak dibentuk lewat midtransChargeBody`);
  }
}

type Action = { name?: string; url?: string };

function reject(message: string, body: Record<string, unknown>): never {
  const code = typeof body.status_code === "string" ? body.status_code : null;
  throw new ChargeRejectedError("MIDTRANS", `Midtrans charge berhasil tapi ${message}`, message, code);
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Ambil url aksi bernama `name` dari jawaban charge, atau null. */
function actionUrl(body: Record<string, unknown>, name: string): string | null {
  const actions = Array.isArray(body.actions) ? (body.actions as Action[]) : [];
  return str(actions.find((a) => a?.name === name)?.url) || null;
}

/** Ubah jawaban charge Midtrans jadi tampilan; melempar ChargeRejectedError bila bidang wajib kosong. */
export function midtransDisplay(method: PaymentMethod, body: Record<string, unknown>): PaymentDisplay {
  switch (method) {
    case "qris": {
      const qrString = str(body.qr_string) || actionUrl(body, "generate-qr-code") || "";
      if (!qrString) reject("tidak mengembalikan QRIS.", body);
      return { kind: "qr", qrString };
    }
    case "va_bca":
    case "va_bni":
    case "va_bri": {
      const va = Array.isArray(body.va_numbers)
        ? (body.va_numbers[0] as { bank?: string; va_number?: string } | undefined)
        : undefined;
      if (!va?.va_number) reject("tidak mengembalikan nomor virtual account.", body);
      return { kind: "va", bank: va.bank || VA_BANK[method]!, number: va.va_number };
    }
    case "va_permata": {
      const number = str(body.permata_va_number);
      if (!number) reject("tidak mengembalikan nomor virtual account Permata.", body);
      return { kind: "va", bank: "permata", number };
    }
    case "va_mandiri": {
      const number = str(body.bill_key);
      const billerCode = str(body.biller_code);
      if (!number || !billerCode) reject("tidak mengembalikan kode tagihan Mandiri.", body);
      return { kind: "va", bank: "mandiri", number, billerCode };
    }
    case "gopay": {
      const deeplink = actionUrl(body, "deeplink-redirect");
      // `generate-qr-code` di GoPay berisi URL GAMBAR QR (hotlink), bukan payload QR mentah;
      // UI yang memutuskan cara menampilkannya.
      const qrString = actionUrl(body, "generate-qr-code");
      if (!deeplink && !qrString) reject("tidak mengembalikan tautan GoPay.", body);
      return { kind: "wallet", deeplink, qrString };
    }
    case "shopeepay": {
      const deeplink = actionUrl(body, "deeplink-redirect");
      if (!deeplink) reject("tidak mengembalikan tautan ShopeePay.", body);
      return { kind: "wallet", deeplink, qrString: null };
    }
    case "card":
    case "alfamart":
    case "indomaret": {
      const url = str(body.redirect_url);
      if (!url) reject("tidak mengembalikan halaman bayar.", body);
      return { kind: "redirect", url };
    }
    default:
      throw new Error(`Metode ${method} tidak didukung Midtrans`);
  }
}
