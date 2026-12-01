import { formatRupiah } from "../format";
import type { BookingStatus } from "../../types/database";

export type PaymentGroup = "LUNAS" | "DP" | "BELUM_BAYAR" | "PERMINTAAN";

export const PAYMENT_GROUP_LABEL: Record<PaymentGroup, string> = {
  LUNAS: "Lunas",
  DP: "DP",
  BELUM_BAYAR: "Belum bayar",
  PERMINTAAN: "Permintaan",
};

/** Satu-satunya sumber aturan status bayar; layar lain wajib memakai ini. */
export function paymentState(b: {
  status: BookingStatus;
  amountDueNow: number;
  amountDueOnSite: number;
  paidOnSiteAt: string | null;
}): { group: PaymentGroup; label: string; paid: number; rest: number } | null {
  const { status, amountDueNow: now, amountDueOnSite: onSite, paidOnSiteAt } = b;
  if (status === "CANCELLED") return null;
  // Belum ada yang ditagih, tetapi seluruh harga tetap terutang bila disetujui (dipakai Tagihan).
  if (status === "REQUESTED") return { group: "PERMINTAAN", label: "Permintaan", paid: 0, rest: now + onSite };
  if (status === "PENDING") {
    return { group: "BELUM_BAYAR", label: "Belum bayar, menunggu QRIS", paid: 0, rest: now + onSite };
  }
  const paidOnline = status === "PAID" ? now : 0;
  if (onSite === 0) {
    return { group: "LUNAS", label: now === 0 ? "Tanpa biaya" : "Lunas", paid: paidOnline, rest: 0 };
  }
  if (paidOnSiteAt) return { group: "LUNAS", label: "Lunas", paid: paidOnline + onSite, rest: 0 };
  if (status === "PAID") {
    return {
      group: "DP",
      label: `DP ${formatRupiah(now)}, sisa ${formatRupiah(onSite)}`,
      paid: now,
      rest: onSite,
    };
  }
  return { group: "BELUM_BAYAR", label: "Belum bayar, di tempat", paid: 0, rest: onSite };
}

/** Argumen `.or()` PostgREST yang setara dengan `paymentState().group`. */
export function paymentGroupOrFilter(group: PaymentGroup): string {
  switch (group) {
    case "LUNAS":
      return "and(status.in.(PAID,CONFIRMED),amount_due_on_site.eq.0),and(status.in.(PAID,CONFIRMED),paid_on_site_at.not.is.null)";
    case "DP":
      return "and(status.eq.PAID,amount_due_on_site.gt.0,paid_on_site_at.is.null)";
    case "BELUM_BAYAR":
      return "and(status.eq.CONFIRMED,amount_due_on_site.gt.0,paid_on_site_at.is.null),status.eq.PENDING";
    case "PERMINTAAN":
      return "status.eq.REQUESTED";
  }
}

/** Teks lencana: Lunas memakai label rinci, DP memuat jumlahnya, lainnya nama kelompok. Satu sumber untuk tabel dan panel. */
export function paymentBadgeLabel(pay: { group: PaymentGroup; label: string; paid: number }): string {
  if (pay.group === "LUNAS") return pay.label;
  if (pay.group === "DP") return `DP ${formatRupiah(pay.paid)}`;
  return PAYMENT_GROUP_LABEL[pay.group];
}

/** Keterangan di bawah lencana bayar: batas QRIS untuk PENDING, selain itu sisa di tempat. Satu sumber untuk Booking dan Hari ini. */
export function paymentNote(
  b: { status: BookingStatus; expiresAt: string },
  pay: { group: PaymentGroup; rest: number },
  nowMs: number,
): string | null {
  if (b.status === "PENDING") {
    return `Menunggu QRIS, ${Math.max(1, Math.ceil((new Date(b.expiresAt).getTime() - nowMs) / 60_000))} menit lagi`;
  }
  return pay.group !== "PERMINTAAN" && pay.rest > 0 ? `Sisa ${formatRupiah(pay.rest)} di tempat` : null;
}
