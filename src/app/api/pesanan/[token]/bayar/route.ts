import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { mapBookingError } from "@/lib/booking/errors";
import { paymentHoldUntil } from "@/lib/booking/pay-request";
import { readBodyText } from "@/lib/http/read-body";
import { loadAvailableMethods, startBookingPayment } from "@/lib/payments/booking-payment";
import { findChargeProvider } from "@/lib/payments/charge-booking";
import { isPaymentMethod, type PaymentMethod } from "@/lib/payments/methods";
import { createAdminClient } from "@/lib/supabase/admin";
import { requestVisitorLocale } from "@/i18n/detect";
import { localizeResponse } from "@/lib/visitor-errors";

const bodySchema = z.object({ method: z.custom<PaymentMethod>(isPaymentMethod) });

const MAX_BODY_BYTES = 1024;

/**
 * POST /api/pesanan/[token]/bayar  body `{ method }`
 *
 * Pelanggan memilih metode dan meminta kode bayar untuk booking PENDING,
 * termasuk permintaan (REQUESTED) yang sudah disetujui merchant. Kode dibuat
 * di sini, bukan saat disetujui: QR dan VA punya masa berlaku pendek
 * (Keputusan 3). Tenggat booking dipendekkan jadi paling lama 15 menit.
 *
 * Tanpa sesi: token akses 48 hex adalah kuncinya. /api/* TIDAK dicakup
 * matcher proxy, jadi semua verifikasi dilakukan di sini. Booking dicari
 * lewat access_token saja (unik dan tak tertebak); merchant_id diambil dari
 * baris itu dan memfilter query berikutnya. Token tidak pernah dikembalikan.
 * Ketukan ganda aman: start_booking_payment memakai ulang kode yang hidup
 * atau menjawab BK111 selama kode lain sedang dibuat.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const text = await readBodyText(request, MAX_BODY_BYTES);
  let body: unknown = null;
  try {
    body = text === null ? null : JSON.parse(text);
  } catch {
    // body tetap null -> ditolak schema
  }
  return localizeResponse(await handlePay(token, body), requestVisitorLocale(request));
}

type PayDeps = {
  createClient: () => ReturnType<typeof createAdminClient>;
  findProvider: typeof findChargeProvider;
  startPayment: typeof startBookingPayment;
};
const realDeps: PayDeps = { createClient: createAdminClient, findProvider: findChargeProvider, startPayment: startBookingPayment };

const failed = (status: number, error: string, code: string) => NextResponse.json({ error, code }, { status });
const mapped = (code: string) => failed(mapBookingError(code).status, mapBookingError(code).message, code);

/** Isi POST; dependensi disuntikkan supaya bisa diuji tanpa DB dan gateway. */
export async function handlePay(token: string, body: unknown, deps: PayDeps = realDeps) {
  if (!/^[0-9a-f]{48}$/.test(token)) return failed(404, "Pesanan tidak ditemukan", "not_found");
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return failed(400, "Metode pembayaran tidak valid", "invalid_body");
  const { method } = parsed.data;

  const admin = deps.createClient();
  const { data: row, error } = await admin
    .from("bookings")
    .select("id, merchant_id, status, expires_at, amount_due_now, customer_name, customer_whatsapp, service_name")
    .eq("access_token", token)
    .maybeSingle();
  if (error) {
    console.error("[api/pesanan/bayar] gagal memuat booking", { error });
    return failed(500, "Gagal memuat pesanan", "PAYMENT_FAILED");
  }
  if (!row) return failed(404, "Pesanan tidak ditemukan", "not_found");
  if (row.status !== "PENDING") return mapped("BK113");

  let available;
  let provider;
  try {
    provider = await deps.findProvider(admin, row.merchant_id);
    if (!provider) return mapped("BK021");
    ({ available } = await loadAvailableMethods(admin, row.merchant_id, provider, Math.round(Number(row.amount_due_now))));
  } catch (loadError) {
    console.error("[api/pesanan/bayar] gagal memuat pengaturan pembayaran", { merchantId: row.merchant_id, error: loadError });
    return failed(500, "Gagal memuat data pembayaran merchant", "PAYMENT_FAILED");
  }
  if (!available.includes(method)) return mapped("BK109");

  const result = await deps.startPayment(admin, {
    bookingId: row.id,
    merchantId: row.merchant_id,
    method,
    provider,
    holdUntil: paymentHoldUntil(row.expires_at, Date.now()),
    customerName: row.customer_name,
    customerPhone: row.customer_whatsapp,
    accessToken: token,
    serviceName: row.service_name,
  });
  if (!result.ok) return failed(result.status, result.message, result.code);
  return NextResponse.json({ ok: true, payment: result.payment });
}
