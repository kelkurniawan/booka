// Pembatalan kode bayar di gateway saat merchant membatalkan booking PENDING (F2). Murni: panggilan gateway disuntikkan.
import type { PaymentProvider } from "@/types/database";

export type GatewayCode = { reference: string; gateway_txn: string | null; method: string; provider: PaymentProvider };

/** Teks bawaan Indonesia; action memberi teks sesuai bahasa dashboard lewat `warning`. */
export const CANCEL_CODE_WARNING =
  "Kode bayar pelanggan masih bisa dipakai sampai kedaluwarsa. Bila pelanggan terlanjur membayar, booking ditandai Kembalikan dana.";

export type CancelOne = (code: GatewayCode) => Promise<"CANCELLED" | "UNSUPPORTED">;

/** Mencoba membatalkan setiap kode; null bila semua berhasil, selain itu teks peringatan. Tidak pernah melempar. */
export async function cancelGatewayCodes(
  codes: readonly GatewayCode[],
  cancelOne: CancelOne,
  warning: string = CANCEL_CODE_WARNING,
): Promise<string | null> {
  let complete = true;
  for (const code of codes) {
    try {
      if ((await cancelOne(code)) !== "CANCELLED") complete = false;
    } catch (error) {
      console.error("[bookings/cancel] gagal membatalkan kode di gateway", { reference: code.reference, error });
      complete = false;
    }
  }
  return complete ? null : warning;
}
