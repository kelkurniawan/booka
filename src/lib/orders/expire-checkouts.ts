import { getAdapter } from "@/lib/payments";
import { loadMerchantCredential } from "@/lib/payments/credentials";
import type { PaymentProviderAdapter } from "@/lib/payments/types";
import type { createAdminClient } from "@/lib/supabase/admin";

export type ExpireDeps = {
  loadCredential: typeof loadMerchantCredential;
  adapterFor: (provider: "MIDTRANS" | "XENDIT") => Pick<PaymentProviderAdapter, "cancelCharge">;
};

const defaultDeps: ExpireDeps = { loadCredential: loadMerchantCredential, adapterFor: getAdapter };

/**
 * Jalankan `run` (RPC kasir, batal, atau ganti cara bayar). Setelah sukses,
 * tautan gateway PENDING pesanan itu dibatalkan supaya tidak bisa dibayar
 * setelah pesanan selesai (F3). Barisnya dimuat SEBELUM `run`, karena RPC
 * bisa mengubah status barisnya. Gagal membatalkan hanya dicatat: tautan
 * tetap mati sendiri saat kedaluwarsa dan webhook-nya jadi DUPLICATE.
 */
export async function expireOrderCheckouts<E>(
  admin: ReturnType<typeof createAdminClient>,
  merchantId: string,
  orderId: string,
  run: () => PromiseLike<{ error: E | null }>,
  deps: ExpireDeps = defaultDeps,
): Promise<E | null> {
  const { data } = await admin
    .from("order_payments")
    .select("provider, reference, gateway_transaction_id")
    .eq("merchant_id", merchantId)
    .eq("order_id", orderId)
    .eq("status", "PENDING")
    .eq("source", "GATEWAY");
  const { error } = await run();
  if (error) return error;

  for (const row of data ?? []) {
    try {
      if (!row.provider) continue;
      const cred = await deps.loadCredential(merchantId, row.provider);
      if (!cred) continue;
      // "card" = jenis halaman gateway (Snap atau Invoice), yang dipakai checkout pesanan meja.
      await deps.adapterFor(row.provider).cancelCharge({
        reference: row.reference,
        transactionId: row.gateway_transaction_id,
        method: "card",
        environment: cred.environment,
        credential: cred.credential,
      });
    } catch (cause) {
      console.error("[pesanan-meja] gagal membatalkan tautan gateway", { merchantId, orderId, reference: row.reference, cause });
    }
  }
  return null;
}

/** Sisa detik sampai pesanan kedaluwarsa, apa adanya: tanpa batas bawah, supaya tautan tidak hidup lebih lama dari pesanan (F3). */
export const checkoutTtlSeconds = (expiresAt: string, now = Date.now()) =>
  Math.floor((Date.parse(expiresAt) - now) / 1000);
