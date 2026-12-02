import type { useTranslations } from "next-intl";

import { dayLabel } from "@/lib/booking/dashboard";
import type { PaymentGroup } from "@/lib/booking/payment-state";
import { formatLongDate, formatRupiah } from "@/lib/format";
import type { Locale } from "@/i18n/locales";
import type { BookingStatus } from "@/types/database";

import type { BookingListItem } from "./booking-state";

/** Fungsi t() namespace `bookings`; helper di sini murni supaya bisa dipakai server dan klien. */
export type BookingsT = ReturnType<typeof useTranslations<"bookings">>;

/** Teks lencana status bayar; setara paymentBadgeLabel() di lib tetapi mengikuti bahasa dashboard. */
export function paymentBadgeText(
  t: BookingsT,
  pay: { group: PaymentGroup; label: string; paid: number },
): string {
  if (pay.group === "LUNAS") return pay.label === "Tanpa biaya" ? t("pay.free") : t("pay.LUNAS");
  if (pay.group === "DP") return t("pay.dpAmount", { amount: formatRupiah(pay.paid) });
  return t(`pay.${pay.group}`);
}

/** Keterangan di bawah lencana bayar; setara paymentNote() di lib. */
export function paymentNoteText(
  t: BookingsT,
  b: { status: BookingStatus; expiresAt: string },
  pay: { group: PaymentGroup; rest: number },
  nowMs: number,
): string | null {
  if (b.status === "PENDING") {
    const minutes = Math.max(1, Math.ceil((new Date(b.expiresAt).getTime() - nowMs) / 60_000));
    return t("pay.noteQris", { minutes });
  }
  return pay.group !== "PERMINTAAN" && pay.rest > 0 ? t("pay.noteRest", { amount: formatRupiah(pay.rest) }) : null;
}

/** Tanda kembalikan dana; setara refundNotice() di booking-state. */
export function refundText(
  t: BookingsT,
  b: Pick<BookingListItem, "status" | "late_paid_at">,
): { label: string; text: string } | null {
  if (!b.late_paid_at) return null;
  if (b.status === "CANCELLED") return { label: t("refund.label"), text: t("refund.afterCancel") };
  if (b.status === "PAID" || b.status === "CONFIRMED") return { label: t("refund.label"), text: t("refund.twice") };
  return null;
}

/** "4 orang, Meja D5"; setara seatText() di lib. Null bila bukan reservasi. */
export function seatLabel(
  t: BookingsT,
  b: { party_size: number | null; table_label: string | null },
): string | null {
  if (b.party_size === null) return null;
  return b.table_label
    ? t("table.seatWithTable", { count: b.party_size, table: b.table_label })
    : t("table.seat", { count: b.party_size });
}

/** Judul kelompok hari; bahasa Indonesia memakai dayLabel() apa adanya. */
export function dayHeading(t: BookingsT, locale: Locale, dateISO: string, todayISO: string): string {
  if (locale === "id") return dayLabel(dateISO, todayISO);
  const diff = Math.round((Date.parse(`${dateISO}T00:00:00Z`) - Date.parse(`${todayISO}T00:00:00Z`)) / 86_400_000);
  const date = formatLongDate(`${dateISO}T12:00:00+07:00`, locale);
  const rel = diff === 0 ? "today" : diff === 1 ? "tomorrow" : diff === -1 ? "yesterday" : null;
  return rel ? t("day.relative", { rel: t(`day.${rel}`), date }) : date;
}
