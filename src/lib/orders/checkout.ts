import "server-only";

import { serverEnv } from "@/lib/env/server";
import { ChargeRejectedError, getAdapter, recordChargeRejection, recordChargeSuccess } from "@/lib/payments";
import { chargeFailureMessage, findChargeProvider } from "@/lib/payments/charge-booking";
import { merchantIsDemo } from "@/lib/demo/role";
import { assertChargeAllowed, paymentsLiveOnly } from "@/lib/payments/environment";
import { loadMerchantCredential } from "@/lib/payments/credentials";
import { isDeliverableWebhookUrl, paymentWebhookUrl } from "@/lib/payments/webhook-url";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";

import { mapOrderError } from "./errors";
import { checkoutTtlSeconds } from "./expire-checkouts";

export type CheckoutResult =
  | { ok: true; url: string }
  | { ok: false; status: number; code: string; message: string };

/** Seam test: tes menyuntik admin, adapter, dan env palsu. */
export type CheckoutDeps = {
  createAdminClient: typeof createAdminClient;
  findProvider: typeof findChargeProvider;
  loadMerchantCredential: typeof loadMerchantCredential;
  getAdapter: typeof getAdapter;
  isDemoMerchant: (merchantId: string) => Promise<boolean>;
  env: Record<string, string | undefined>;
};
const realDeps: CheckoutDeps = {
  createAdminClient,
  findProvider: findChargeProvider,
  loadMerchantCredential,
  getAdapter,
  isDemoMerchant: (id) => merchantIsDemo(createAdminClient(), id),
  env: process.env,
};

const failed = (code: string): CheckoutResult => ({ ok: false, ...mapOrderError(code) });

/**
 * Halaman bayar di gateway milik merchant; uang tidak pernah lewat Marky.
 * start_order_payment memakai ulang tautan yang masih hidup.
 */
export async function startOrderCheckout(token: string, deps: CheckoutDeps = realDeps): Promise<CheckoutResult> {
  const admin = deps.createAdminClient();
  const { data: order, error } = await admin
    .from("orders")
    .select("merchant_id, code, table_label")
    .eq("access_token", token)
    .maybeSingle();
  if (error) {
    console.error("[meja/bayar] gagal memuat pesanan", { error });
    return failed("");
  }
  if (!order) return failed("BK099");
  const merchantId = order.merchant_id;

  let paymentId: string | null = null;
  try {
    const provider = await deps.findProvider(admin, merchantId);
    if (!provider) return failed("BK094");

    const started = await admin.rpc("start_order_payment", { p_token: token, p_provider: provider });
    const payment = started.data?.[0];
    if (started.error || !payment) {
      if (!started.error?.code?.startsWith("BK")) {
        console.error("[meja/bayar] start_order_payment gagal", { merchantId, code: started.error?.code });
      }
      return failed(started.error?.code ?? "");
    }
    if (payment.checkout_url) return { ok: true, url: payment.checkout_url };
    paymentId = payment.payment_id;

    const credential = await deps.loadMerchantCredential(merchantId, provider);
    if (!credential) return failed("BK094");
    assertChargeAllowed(provider, credential, paymentsLiveOnly(deps.env, await deps.isDemoMerchant(merchantId)));

    const appUrl = serverEnv().appUrl;
    const notificationUrl = paymentWebhookUrl(appUrl, provider);
    const checkout = await deps.getAdapter(provider).createCheckout({
      reference: payment.reference,
      amount: payment.amount,
      environment: credential.environment,
      credential: credential.credential,
      description: `Pesanan ${order.code}, ${order.table_label}`,
      returnUrl: new URL(ROUTES.tableOrderStatus(token), appUrl).toString(),
      expiresInSeconds: checkoutTtlSeconds(payment.expires_at),
      notificationUrl: isDeliverableWebhookUrl(notificationUrl) ? notificationUrl : undefined,
    });

    const saved = await admin
      .from("order_payments")
      .update({ checkout_url: checkout.checkoutUrl, gateway_transaction_id: checkout.transactionId })
      .eq("id", paymentId)
      .eq("merchant_id", merchantId);
    // Gagal menyimpan hanya berarti tautan tidak bisa dipakai ulang; webhook
    // tetap cocok lewat referensi.
    if (saved.error) console.error("[meja/bayar] gagal menyimpan tautan", { merchantId, error: saved.error });

    await recordChargeSuccess(admin, merchantId, provider);
    return { ok: true, url: checkout.checkoutUrl };
  } catch (cause) {
    console.error("[meja/bayar] gagal membuat halaman bayar", { merchantId, paymentId, error: cause });
    if (cause instanceof ChargeRejectedError) {
      // Ditolak definitif: referensi ini tidak pernah jadi transaksi.
      if (paymentId) {
        await admin.from("order_payments").update({ status: "EXPIRED" }).eq("id", paymentId).eq("merchant_id", merchantId);
      }
      await recordChargeRejection(admin, merchantId, cause);
    }
    return {
      ok: false,
      status: 502,
      code: "GATEWAY",
      // Pesan khusus QRIS pada jalur booking disesuaikan; teks gateway tidak diteruskan.
      message: chargeFailureMessage(cause).replace("QRIS ", "online ").replace("kode pembayaran", "halaman pembayaran"),
    };
  }
}
