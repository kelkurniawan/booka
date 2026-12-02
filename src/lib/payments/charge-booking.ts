import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { ChargeRejectedError } from "@/lib/payments/errors";
import { isSandboxBlocked, paymentsLiveOnly, SandboxBlockedError } from "@/lib/payments/environment";
import { METHOD_INFO, type PaymentMethod } from "@/lib/payments/methods";
import { selectActiveConnection } from "@/lib/payments/select-connection";
import type { Database, PaymentProvider } from "@/types/database";

/**
 * Provider yang dipakai untuk menagih merchant ini, atau null bila tidak ada
 * koneksi ACTIVE. Merchant bisa punya koneksi ACTIVE di kedua provider:
 * pilihan eksplisit (`active_payment_provider`) menang selama masih ACTIVE,
 * selain itu yang paling lama tersambung (aturan di select-connection.ts,
 * dipakai juga halaman Pembayaran). Saat `liveOnly` koneksi SANDBOX dilewati,
 * jadi merchant itu diperlakukan seperti tanpa koneksi (BK108, tanpa QR).
 * Melempar bila query gagal.
 */
export async function findChargeProvider(
  admin: SupabaseClient<Database>,
  merchantId: string,
  liveOnlyOverride?: boolean,
): Promise<PaymentProvider | null> {
  const [merchant, connections] = await Promise.all([
    admin.from("merchants").select("active_payment_provider, demo_role").eq("id", merchantId).maybeSingle(),
    admin
      .from("payment_connections")
      .select("provider, environment")
      .eq("merchant_id", merchantId)
      .eq("status", "ACTIVE")
      .order("connected_at", { ascending: true }),
  ]);
  if (merchant.error) throw merchant.error;
  if (connections.error) throw connections.error;
  // Aturan sandbox per merchant: akun demo boleh sandbox di produksi.
  const liveOnly = liveOnlyOverride ?? paymentsLiveOnly(process.env, merchant.data?.demo_role != null);

  return (
    selectActiveConnection(
      (connections.data ?? []).filter((c) => !isSandboxBlocked(c.environment, liveOnly)),
      merchant.data?.active_payment_provider ?? null,
    )?.provider ?? null
  );
}

/**
 * Pesan untuk pelanggan; pesan provider mentah tidak pernah diteruskan.
 * Kata "QRIS" diganti nama metode yang dicoba; untuk QRIS teksnya tetap.
 */
export function chargeFailureMessage(error: unknown, method: PaymentMethod = "qris"): string {
  const label = METHOD_INFO[method].label;
  if (error instanceof SandboxBlockedError) {
    return `Merchant belum bisa menerima pembayaran ${label} saat ini. Silakan hubungi merchant secara langsung.`;
  }
  return error instanceof ChargeRejectedError
    ? `Merchant belum bisa menerima pembayaran ${label} saat ini karena ada masalah pada koneksi payment gateway-nya. Ini bukan gangguan sementara. Silakan hubungi merchant secara langsung, bukan mencoba lagi.`
    : "Gagal membuat kode pembayaran, silakan coba lagi.";
}
