import "server-only";

import { NextResponse } from "next/server";

import { getAdapter } from "@/lib/payments";
import { loadMerchantCredential } from "@/lib/payments/credentials";
import { merchantIsDemo } from "@/lib/demo/role";
import { isSandboxBlocked, SANDBOX_BLOCKED_CODE } from "@/lib/payments/environment";
import {
  PaymentUnverifiableError,
  verifyMidtransPayment,
  verifyXenditPayment,
} from "@/lib/payments/verify-payment";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PaymentProvider } from "@/types/database";

import type { OrderWebhook } from "./webhook-parse";

export { parseOrderWebhook } from "./webhook-parse";

type PaymentRow = { id: string; merchant_id: string };

/** Seam test: webhook.test.ts menyuntik versi palsu. */
export type OrderWebhookDeps = {
  findPayment: (provider: PaymentProvider, reference: string) => Promise<{ data: PaymentRow | null; error: unknown }>;
  loadMerchantCredential: typeof loadMerchantCredential;
  /** Akun demo boleh sandbox di produksi; gagal tertutup (false). */
  isDemoMerchant: (merchantId: string) => Promise<boolean>;
  getAdapter: typeof getAdapter;
  settle: (
    paymentId: string,
    amount: number,
    channel: string | null,
    transactionId: string | null,
  ) => Promise<{ result: string | null; error: { code?: string; message: string } | null }>;
  /** fetch ke API status gateway (verifikasi ulang). */
  fetch: typeof fetch;
};

const defaultDeps: OrderWebhookDeps = {
  isDemoMerchant: (id) => merchantIsDemo(createAdminClient(), id),
  async findPayment(provider, reference) {
    return createAdminClient()
      .from("order_payments")
      .select("id, merchant_id")
      .eq("reference", reference)
      .eq("provider", provider)
      .maybeSingle();
  },
  loadMerchantCredential,
  getAdapter,
  async settle(paymentId, amount, channel, transactionId) {
    const { data, error } = await createAdminClient().rpc("settle_order_payment", {
      p_payment_id: paymentId,
      p_amount: amount,
      p_channel: channel,
      p_txn: transactionId,
    });
    return { result: data, error };
  },
  fetch: (...args) => fetch(...args),
};

/**
 * Aturan sama dengan webhook booking: signature diverifikasi dengan
 * kredensial merchant pemilik baris, dan balasan 2xx kecuali gateway memang
 * perlu mengulang. Idempotensi ditegakkan settle_order_payment.
 */
export async function handleOrderWebhook(
  provider: PaymentProvider,
  event: OrderWebhook,
  body: Record<string, unknown>,
  headers: Record<string, string>,
  deps: OrderWebhookDeps = defaultDeps,
): Promise<NextResponse> {
  const { data: payment, error } = await deps.findPayment(provider, event.reference);
  if (error) {
    console.error("[webhooks/meja] gagal memuat pembayaran", { provider, reference: event.reference, error });
    return NextResponse.json({ error: "Gagal memuat pembayaran" }, { status: 500 });
  }
  if (!payment) {
    console.warn("[webhooks/meja] referensi tidak dikenal", { provider, reference: event.reference });
    return NextResponse.json({ ok: true });
  }

  const credential = await deps.loadMerchantCredential(payment.merchant_id, provider);
  if (!credential) {
    console.error("[webhooks/meja] kredensial merchant tidak aktif", { provider, merchantId: payment.merchant_id });
    return NextResponse.json({ error: "Kredensial tidak ditemukan" }, { status: 401 });
  }
  const valid = deps.getAdapter(provider).verifyWebhookSignature({
    body,
    headers,
    credential: credential.credential,
    webhookToken: credential.webhookToken,
  });
  if (!valid) {
    console.warn("[webhooks/meja] signature tidak valid", { provider, paymentId: payment.id });
    return NextResponse.json({ error: "Signature tidak valid" }, { status: 401 });
  }

  // Koneksi uji di produksi live-only: tanpa verifikasi dan tanpa pelunasan, 200 supaya tidak diulang.
  // Cari demo_role hanya bila aturan global memblokir (koneksi SANDBOX di produksi).
  if (isSandboxBlocked(credential.environment) && !(await deps.isDemoMerchant(payment.merchant_id))) {
    console.warn(`[webhooks/meja] ${SANDBOX_BLOCKED_CODE} notifikasi dari koneksi sandbox diabaikan`, {
      provider,
      paymentId: payment.id,
    });
    return NextResponse.json({ ok: true });
  }

  if (!event.paid) return NextResponse.json({ ok: true });

  // Status dan nominal dari API gateway, bukan dari notifikasi (M1, M2).
  // Xendit: transactionId notifikasi invoice adalah id invoice.
  let verified;
  try {
    verified =
      provider === "MIDTRANS"
        ? await verifyMidtransPayment(event.reference, credential.credential, deps.fetch, credential.environment)
        : await verifyXenditPayment({ kind: "invoice", id: event.transactionId ?? "" }, credential.credential, deps.fetch);
    // API status bisa tertinggal dari notifikasi: PENDING diulang (503), bukan dibuang.
    if (verified.status === "PENDING") throw new PaymentUnverifiableError("API gateway masih mencatat PENDING");
  } catch (cause) {
    console.error("[webhooks/meja] BK107 pembayaran tidak bisa diverifikasi ke gateway", {
      provider,
      paymentId: payment.id,
      error: cause instanceof Error ? cause.message : String(cause),
    });
    return NextResponse.json(
      { error: "BK107", message: "Pembayaran belum bisa diverifikasi ke gateway. Coba lagi nanti." },
      { status: 503 },
    );
  }
  if (verified.status !== "PAID" || verified.reference !== event.reference || !Number.isInteger(verified.amount)) {
    console.warn("[webhooks/meja] BK106 notifikasi lunas tidak cocok dengan API gateway", {
      provider,
      paymentId: payment.id,
      status: verified.status,
      amount: verified.amount,
      referenceMatches: verified.reference === event.reference,
    });
    return NextResponse.json({ ok: true });
  }

  // Nominal diperiksa settle_order_payment terhadap baris pembayaran (BK102).
  const settled = await deps.settle(payment.id, verified.amount, event.channel, verified.transactionId);
  if (settled.error) {
    // BK102: mengulang tidak akan mengubah nominal; butuh pemeriksaan manual.
    if (settled.error.code === "BK102") {
      console.error("[webhooks/meja] nominal tidak cocok", { provider, paymentId: payment.id, amount: verified.amount });
      return NextResponse.json({ ok: true });
    }
    console.error("[webhooks/meja] gagal melunasi", { paymentId: payment.id, code: settled.error.code });
    return NextResponse.json({ error: "Gagal memperbarui pesanan" }, { status: 500 });
  }
  if (settled.result === "DUPLICATE") {
    console.warn("[webhooks/meja] pembayaran ganda, perlu pengembalian dana", { paymentId: payment.id });
  }
  return NextResponse.json({ ok: true });
}
