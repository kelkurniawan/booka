import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";

import { mapPublicBookingError } from "@/lib/booking/errors";
import { serverEnv } from "@/lib/env/server";
import { getAdapter, recordChargeRejection, recordChargeSuccess } from "@/lib/payments";
import { chargeFailureMessage } from "@/lib/payments/charge-booking";
import { loadMerchantCredential, type MerchantCredential } from "@/lib/payments/credentials";
import { merchantIsDemo } from "@/lib/demo/role";
import { assertChargeAllowed, paymentsLiveOnly } from "@/lib/payments/environment";
import { ChargeRejectedError, isChannelInactive } from "@/lib/payments/errors";
import { availableMethods, isPaymentMethod, type PaymentMethod } from "@/lib/payments/methods";
import type { Charge, PaymentDisplay } from "@/lib/payments/types";
import { toPaymentDisplay } from "@/lib/payments/payment-view";
import { isDeliverableWebhookUrl, paymentWebhookUrl } from "@/lib/payments/webhook-url";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, PaymentProvider } from "@/types/database";

export type PaymentView = {
  paymentId: string;
  method: PaymentMethod;
  status: "PENDING";
  display: PaymentDisplay;
  expiresAt: string;
  amount: number;
};

export type StartPaymentResult =
  | { ok: true; payment: PaymentView }
  | { ok: false; status: number; code: string; message: string };

type Admin = SupabaseClient<Database>;

type Deps = {
  getAdapter: typeof getAdapter;
  loadMerchantCredential: typeof loadMerchantCredential;
  /** Akun demo boleh sandbox di produksi; gagal tertutup (false) bila tak terbaca. */
  isDemoMerchant: (merchantId: string) => Promise<boolean>;
  /** Env untuk aturan sandbox (BK108); bawaan process.env. */
  env?: Record<string, string | undefined>;
  /** Tugas setelah respons terkirim (`after()`). */
  schedule: (task: () => unknown) => void;
};
const realDeps: Deps = {
  getAdapter,
  loadMerchantCredential,
  isDemoMerchant: (id) => merchantIsDemo(createAdminClient(), id),
  schedule: (task) => after(task),
};

/** Galat RPC (BK109 sampai BK113, 55P03 jadi BUSY) atau galat tak dikenal (500). */
function failure(code: string | null | undefined): StartPaymentResult {
  const { mapped, code: stable } = mapPublicBookingError(code);
  return stable
    ? { ok: false, status: mapped.status, code: stable, message: mapped.message }
    : { ok: false, status: 500, code: "PAYMENT_FAILED", message: "Gagal memproses pembayaran, silakan coba lagi." };
}

/**
 * Metode yang bisa dipakai booking ini sekarang (urutan katalog) dan metode
 * utama merchant. Melempar bila query gagal. `payment_method_limits` tabel
 * global tanpa merchant_id; `merchant_settings` difilter merchant_id.
 */
export async function loadAvailableMethods(
  admin: Admin,
  merchantId: string,
  provider: PaymentProvider,
  amount: number,
): Promise<{ available: PaymentMethod[]; defaultMethod: string | null }> {
  const [settings, limits] = await Promise.all([
    admin
      .from("merchant_settings")
      .select("payment_methods, default_payment_method, unavailable_methods")
      .eq("merchant_id", merchantId)
      .maybeSingle(),
    admin.from("payment_method_limits").select("provider, method, min_amount, max_amount").eq("provider", provider),
  ]);
  if (settings.error) throw settings.error;
  if (limits.error) throw limits.error;
  return {
    available: availableMethods({
      enabled: settings.data?.payment_methods ?? [],
      unavailable: settings.data?.unavailable_methods ?? [],
      provider,
      amount,
      limits: limits.data ?? [],
    }),
    defaultMethod: settings.data?.default_payment_method ?? null,
  };
}

/**
 * Membuat (atau memakai ulang) kode bayar booking di gateway merchant; uang
 * tidak pernah lewat Marky. `start_booking_payment` yang memutuskan di bawah
 * kunci merchant: kode PENDING metode sama dipakai ulang tanpa memanggil
 * gateway, baris CREATING baru berarti hanya pemanggil ini yang menagih
 * (pemanggil lain mendapat BK111). Jadi ketukan ganda dan replay tidak pernah
 * menagih dua kali.
 */
export async function startBookingPayment(
  admin: Admin,
  input: {
    bookingId: string;
    merchantId: string;
    method: PaymentMethod;
    provider: PaymentProvider;
    holdUntil: string;
    customerName: string;
    customerPhone: string;
    accessToken: string;
    serviceName: string;
  },
  deps: Deps = realDeps,
): Promise<StartPaymentResult> {
  const { bookingId, merchantId, method, provider } = input;

  const started = await admin.rpc("start_booking_payment", {
    p_booking_id: bookingId,
    p_method: method,
    p_provider: provider,
    p_hold_until: input.holdUntil,
  });
  const row = started.data?.[0];
  if (started.error || !row) {
    const code = started.error?.code;
    if (!code?.startsWith("BK") && code !== "55P03") {
      console.error("[payments/booking] start_booking_payment gagal", { bookingId, merchantId, code });
    }
    return failure(code);
  }

  const view = (display: PaymentDisplay): StartPaymentResult => ({
    ok: true,
    payment: { paymentId: row.payment_id, method, status: "PENDING", display, expiresAt: row.expires_at, amount: Number(row.amount) },
  });

  if (row.status === "PENDING") {
    const display = toPaymentDisplay(row.display);
    if (display) return view(display);
    console.error("[payments/booking] kode PENDING tanpa tampilan", { bookingId, paymentId: row.payment_id });
    return failure(undefined);
  }

  let cred: MerchantCredential;
  let charge: Charge;
  // Terisi tepat sebelum gateway dipanggil: kode mungkin sudah dibuat walau jawabannya hilang.
  let attempted: MerchantCredential | null = null;
  try {
    const loaded = await deps.loadMerchantCredential(merchantId, provider);
    // Race langka: koneksi dicabut tepat setelah findChargeProvider.
    if (!loaded) throw new Error("Kredensial payment gateway tidak ditemukan");
    // Sebelum panggilan gateway apa pun (BK108).
    assertChargeAllowed(provider, loaded, paymentsLiveOnly(deps.env ?? process.env, await deps.isDemoMerchant(merchantId)));
    cred = loaded;

    const appUrl = serverEnv().appUrl;
    const notificationUrl = paymentWebhookUrl(appUrl, provider);
    attempted = cred;
    charge = await deps.getAdapter(provider).createCharge({
      reference: row.reference,
      method,
      amount: Number(row.amount),
      environment: cred.environment,
      credential: cred.credential,
      expiresAt: row.expires_at,
      notificationUrl: isDeliverableWebhookUrl(notificationUrl) ? notificationUrl : undefined,
      returnUrl: new URL(ROUTES.bookingStatus(input.accessToken), appUrl).toString(),
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      description: `Booking ${input.serviceName}`,
    });
  } catch (error) {
    console.error("[payments/booking] gagal membuat kode bayar", { bookingId, merchantId, provider, method, error });
    // Timeout atau jaringan: gateway mungkin sudah membuat kodenya, batalkan lewat referensi baris.
    if (attempted && !(error instanceof ChargeRejectedError)) {
      try {
        await deps.getAdapter(provider).cancelCharge({
          reference: row.reference, transactionId: null, method, environment: attempted.environment, credential: attempted.credential,
        });
      } catch (cancelError) {
        console.error("[payments/booking] gagal membatalkan kode setelah galat jaringan", { bookingId, reference: row.reference, error: cancelError });
      }
    }
    const failed = await admin.rpc("fail_booking_payment", { p_payment_id: row.payment_id });
    // Baris CREATING yang tertinggal dianggap gagal setelah 30 detik oleh RPC berikutnya.
    if (failed.error) console.error("[payments/booking] fail_booking_payment gagal", { bookingId, code: failed.error.code });

    // QRIS tetap memakai perilaku lama: metode terakhir tidak pernah dimatikan otomatis.
    if (method !== "qris" && isChannelInactive(error)) {
      const marked = await admin.rpc("mark_method_unavailable", { p_merchant_id: merchantId, p_method: method });
      if (marked.error) console.error("[payments/booking] mark_method_unavailable gagal", { merchantId, method, code: marked.error.code });
      return failure("BK109");
    }
    // Hanya penolakan DEFINITIF gateway menandai koneksi bermasalah.
    if (error instanceof ChargeRejectedError) await recordChargeRejection(admin, merchantId, error);
    return { ok: false, status: 502, code: "GATEWAY", message: chargeFailureMessage(error, method) };
  }

  const completed = await admin.rpc("complete_booking_payment", {
    p_payment_id: row.payment_id,
    p_display: charge.display as unknown as Record<string, unknown>,
    p_txn: charge.transactionId,
  });
  if (completed.error || completed.data !== true) {
    // Booking sudah dibatalkan, dibayar, atau baris diambil alih: kode baru tidak boleh tetap bisa dibayar.
    try {
      await deps.getAdapter(provider).cancelCharge({ reference: charge.reference, transactionId: charge.transactionId, method, environment: cred.environment, credential: cred.credential });
    } catch (cancelError) {
      console.error("[payments/booking] gagal membatalkan kode yang tidak tersimpan", { bookingId, reference: charge.reference, error: cancelError });
    }
    if (completed.error) {
      console.error("[payments/booking] complete_booking_payment gagal", { bookingId, code: completed.error.code });
      return failure(completed.error.code);
    }
    return failure("BK113");
  }

  // Kegagalan menulis kesehatan tidak pernah menggagalkan charge yang sukses.
  await recordChargeSuccess(admin, merchantId, provider);

  const superseded = row.superseded ?? [];
  if (superseded.length) {
    // Kode lama tetap SUPERSEDED dan tetap bisa dilunasi bila terlanjur dibayar (P2).
    deps.schedule(async () => {
      for (const old of superseded) {
        try {
          if (!isPaymentMethod(old.method)) continue;
          const oldCred = await deps.loadMerchantCredential(merchantId, old.provider);
          if (!oldCred) continue;
          await deps.getAdapter(old.provider).cancelCharge({
            reference: old.reference,
            transactionId: old.gateway_txn,
            method: old.method,
            environment: oldCred.environment,
            credential: oldCred.credential,
          });
        } catch (cancelError) {
          console.error("[payments/booking] gagal membatalkan kode lama", { bookingId, reference: old.reference, error: cancelError });
        }
      }
    });
  }

  return view(charge.display);
}
