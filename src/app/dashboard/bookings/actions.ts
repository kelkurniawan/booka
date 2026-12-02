"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { z } from "zod";

import { errorText } from "@/lib/i18n-errors";
import { notifyBookingCreated, notifyRequestDecided } from "@/lib/notify/dispatch";
import { getAdapter } from "@/lib/payments";
import { findChargeProvider } from "@/lib/payments/charge-booking";
import { loadMerchantCredential } from "@/lib/payments/credentials";
import { isPaymentMethod } from "@/lib/payments/methods";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { OnSitePaymentMethod } from "@/types/database";
import { cancelBookingSchema } from "@/lib/validations/booking";

import { cancelGatewayCodes } from "./cancel-codes";
import { createManualBookingOp } from "./manual-booking-op";
import { rescheduleBookingOp } from "./reschedule-op";
import {
  type ManualBookingInput,
  type ManualBookingResult,
} from "./manual-booking";
import { MERCHANT_CANCEL_REASON, type CancelBookingResult } from "./booking-state";

/**
 * Pembatalan manual oleh merchant. Kepemilikan ditegakkan oleh filter
 * `.eq("id", ...).eq("merchant_id", ...)` DAN oleh RLS policy
 * "bookings_cancel_own" (supabase/migrations/20260819000200_bookings_merchant_cancel.sql)
 * sekaligus, bukan oleh pemeriksaan SELECT terpisah sebelum update ini --
 * kalau baris tidak ditemukan lewat filter gabungan itu (bukan milik
 * merchant ini, atau statusnya bukan PENDING/PAID lagi), update tidak
 * mengubah apa pun dan `data` di bawah bernilai null.
 */
export async function cancelBooking(id: string): Promise<CancelBookingResult> {
  const t = await getTranslations("bookings");
  const parsed = cancelBookingSchema.safeParse({ id });
  if (!parsed.success) {
    return { ok: false, message: t("actions.invalid") };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect(ROUTES.login);

  // F2: booking PENDING yang sudah punya kode bayar -> batalkan kode di gateway dulu.
  // Gagal atau tidak didukung tidak menggagalkan aksi; merchant diberi peringatan.
  const warning = await cancelPendingCodes(supabase, user.id, parsed.data.id, t("actions.codeWarning"));

  const { data, error } = await supabase
    .from("bookings")
    .update({
      status: "CANCELLED",
      cancelled_at: new Date().toISOString(),
      cancel_reason: MERCHANT_CANCEL_REASON,
    })
    .eq("id", parsed.data.id)
    .eq("merchant_id", user.id)
    .in("status", ["PENDING", "PAID", "CONFIRMED"])
    .select("id")
    .maybeSingle();

  if (error) {
    return { ok: false, message: t("actions.cancelFailed") };
  }

  if (!data) {
    // Tidak ada baris yang cocok filter -- entah bukan milik merchant ini,
    // entah statusnya sudah CANCELLED sebelumnya (mis. cron sudah lebih
    // dulu membatalkannya karena PENDING kedaluwarsa). Pesan jelas untuk
    // merchant, bukan error mentah.
    return {
      ok: false,
      message: t("actions.alreadyCancelled"),
    };
  }

  revalidatePath(ROUTES.dashboard, "layout");
  return warning ? { ok: true, warning } : { ok: true };
}

/**
 * Peringatan bila ada kode bayar PENDING/SUPERSEDED yang tidak bisa dibatalkan di gateway; null bila tidak ada
 * atau semua berhasil. Tidak pernah melempar. `gateway_txn` tidak terbaca role authenticated, jadi baris
 * dibaca lewat admin client dan difilter merchant_id.
 */
async function cancelPendingCodes(
  supabase: Awaited<ReturnType<typeof createClient>>,
  merchantId: string,
  bookingId: string,
  codeWarning: string,
): Promise<string | null> {
  try {
    const { data: booking } = await supabase
      .from("bookings")
      .select("status")
      .eq("id", bookingId)
      .eq("merchant_id", merchantId)
      .maybeSingle();
    if (booking?.status !== "PENDING") return null;

    const admin = createAdminClient();
    const { data: rows, error } = await admin
      .from("booking_payments")
      .select("reference, gateway_txn, method, provider")
      .eq("booking_id", bookingId)
      .eq("merchant_id", merchantId)
      .in("status", ["PENDING", "SUPERSEDED"]);
    if (error) throw error;

    return await cancelGatewayCodes(rows ?? [], async (code) => {
      if (!isPaymentMethod(code.method)) return "UNSUPPORTED";
      const cred = await loadMerchantCredential(merchantId, code.provider);
      if (!cred) throw new Error("Kredensial payment gateway tidak ditemukan");
      return getAdapter(code.provider).cancelCharge({
        reference: code.reference,
        transactionId: code.gateway_txn,
        method: code.method,
        environment: cred.environment,
        credential: cred.credential,
      });
    }, codeWarning);
  } catch (error) {
    console.error("[bookings/cancel] gagal memuat kode bayar", { bookingId, merchantId, error });
    return codeWarning;
  }
}

const RPC_ERROR_CODES = ["BK030", "BK031", "BK032", "BK037", "BK033"] as const;

function rpcErrorMessage(t: Awaited<ReturnType<typeof getTranslations<"bookings">>>, code: string | undefined): string {
  const known = RPC_ERROR_CODES.find((c) => c === code);
  return known ? t(`actions.rpc.${known}`) : t("actions.saveFailed");
}

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(ROUTES.login);
  return { supabase, user };
}

/** Setujui atau tolak permintaan booking (status REQUESTED). */
export async function decideRequest(id: string, approve: boolean): Promise<CancelBookingResult> {
  const t = await getTranslations("bookings");
  const parsed = cancelBookingSchema.safeParse({ id });
  if (!parsed.success) return { ok: false, message: t("actions.invalid") };

  const { supabase, user } = await requireUser();

  if (approve) {
    // Permintaan berbayar butuh gateway aktif untuk membuat tagihan DP.
    const { data: booking } = await supabase
      .from("bookings")
      .select("amount_due_now")
      .eq("id", parsed.data.id)
      .eq("merchant_id", user.id)
      .maybeSingle();
    if (booking && booking.amount_due_now > 0) {
      try {
        const provider = await findChargeProvider(createAdminClient(), user.id);
        if (!provider) {
          return {
            ok: false,
            message: t("actions.enablePayments"),
          };
        }
      } catch {
        return { ok: false, message: t("actions.saveFailed") };
      }
    }
  }

  const { error } = await supabase.rpc("decide_booking_request", {
    p_booking_id: parsed.data.id,
    p_approve: approve === true,
  });
  if (error) return { ok: false, message: rpcErrorMessage(t, error.code) };

  after(() => notifyRequestDecided(parsed.data.id));
  revalidatePath(ROUTES.dashboard, "layout");
  return { ok: true };
}

/** Tandai sisa pembayaran di tempat sudah diterima. */
export async function markPaidOnSite(
  id: string,
  method: OnSitePaymentMethod,
): Promise<CancelBookingResult> {
  const t = await getTranslations("bookings");
  const parsed = cancelBookingSchema.safeParse({ id });
  if (!parsed.success) return { ok: false, message: t("actions.invalid") };
  if (!["CASH", "QRIS", "TRANSFER"].includes(method)) {
    return { ok: false, message: t("actions.invalidMethod") };
  }

  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("mark_booking_paid_on_site", {
    p_booking_id: parsed.data.id,
    p_method: method,
  });
  if (error) return { ok: false, message: rpcErrorMessage(t, error.code) };

  revalidatePath(ROUTES.dashboard, "layout");
  return { ok: true };
}

/** Catat pelanggan hadir (true) atau tidak datang (false). */
export async function markAttendance(id: string, attended: boolean): Promise<CancelBookingResult> {
  const t = await getTranslations("bookings");
  const parsed = cancelBookingSchema.safeParse({ id });
  if (!parsed.success) return { ok: false, message: t("actions.invalid") };

  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("mark_booking_attendance", {
    p_booking_id: parsed.data.id,
    p_attended: attended === true,
  });
  if (error) return { ok: false, message: rpcErrorMessage(t, error.code) };

  revalidatePath(ROUTES.dashboard, "layout");
  return { ok: true };
}

/** Jadwal ulang oleh merchant; batas 3 kali dan bentrok ditegakkan RPC. courtId: lapangan tujuan (sewa), null = tetap atau otomatis. */
export async function rescheduleBooking(id: string, newStartISO: string, courtId: string | null = null): Promise<CancelBookingResult> {
  const t = await getTranslations("bookings");
  const { supabase } = await requireUser();
  const result = await rescheduleBookingOp(supabase, id, newStartISO, courtId, (key) => t(`errors.reschedule.${key}`));
  if (result.ok) revalidatePath(ROUTES.dashboard, "layout");
  return result;
}

/** Catat booking dari telepon/walk-in: langsung CONFIRMED, bayar di tempat. */
export async function createManualBooking(input: ManualBookingInput): Promise<ManualBookingResult> {
  const t = await getTranslations("bookings");
  const { supabase } = await requireUser();
  const te = await getTranslations("errors");
  const result = await createManualBookingOp(
    supabase,
    input,
    (key) => t(`errors.manual.${key}`),
    (code) => errorText(te, code, "bookingFailed"),
  );
  if (!result.ok) return result;

  after(() => notifyBookingCreated(result.id));
  revalidatePath(ROUTES.dashboard, "layout");
  return result;
}
