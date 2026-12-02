// Keadaan masuk dari tautan iklan (?t=) atau ?kode=. Murni, supaya bisa diuji.

import { ID_BOOKING_T, type BookingT } from "@/lib/booking/booking-text";

export type EntryNotice = "VOUCHER_APPLIED" | "VOUCHER_EXPIRED" | "SERVICE_GONE";

export type Entry = {
  serviceId: string | null;
  voucherCode: string | null;
  notice: EntryNotice | null;
};

export const NO_ENTRY: Entry = { serviceId: null, voucherCode: null, notice: null };

/** Hasil cek kode ke server; null = belum diperiksa. */
export type VoucherState = "VALID" | "EXPIRED" | null;

export function resolveEntry(
  link: { serviceId: string | null; voucherCode: string | null } | null,
  services: { id: string }[],
  voucherState: VoucherState,
): Entry {
  if (!link) return NO_ENTRY;
  const gone = link.serviceId !== null && !services.some((s) => s.id === link.serviceId);
  const serviceId = gone ? null : link.serviceId;
  if (voucherState === "EXPIRED") {
    return { serviceId, voucherCode: null, notice: gone ? "SERVICE_GONE" : "VOUCHER_EXPIRED" };
  }
  const notice = gone ? "SERVICE_GONE" : voucherState === "VALID" ? "VOUCHER_APPLIED" : null;
  return { serviceId, voucherCode: link.voucherCode, notice };
}

// shortcut: dicocokkan lewat teks Indonesia dari mapBookingError (BK050/BK051); bila rute cek
// voucher mengirim pesan dalam bahasa lain, cocokkan lewat kode galat dari respons.
const EXPIRED_MESSAGES = new Set([
  "Kode voucher tidak ditemukan atau sudah tidak berlaku.",
  "Voucher ini belum berlaku atau sudah berakhir.",
]);

/**
 * Pesan saat kode dari tautan gagal dipasang. `Error` dari rute cek membawa
 * alasan server; hanya kode hilang/berakhir yang memakai teks papan "tidak
 * berlaku". Selain Error (jaringan putus) dipakai teks netral.
 */
export function voucherFailureMessage(
  error: unknown,
  code: string,
  t: BookingT = ID_BOOKING_T,
): { title: string; body: string } {
  const normal = t("voucher.normalPrice");
  if (!(error instanceof Error) || error instanceof TypeError) {
    return { title: t("voucher.cantCheck"), body: normal };
  }
  if (EXPIRED_MESSAGES.has(error.message)) {
    return { title: t("voucher.expired", { code }), body: normal };
  }
  return {
    title: t("voucher.notApplied", { code }),
    body: t("voucher.reasonThenNormal", { reason: error.message.replace(/\.$/, ""), normal }),
  };
}
