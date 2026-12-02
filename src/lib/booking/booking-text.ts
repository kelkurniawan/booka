import type { useTranslations } from "next-intl";
import { createTranslator } from "use-intl/core";

import booking from "../../../messages/id/booking.json";

/** Penerjemah namespace `booking`: useTranslations (klien), getTranslations (server), atau ID_BOOKING_T. */
export type BookingT = ReturnType<typeof useTranslations<"booking">>;

/**
 * Teks Indonesia dari katalog yang sama dengan halaman pengunjung. Fungsi label di lib memakainya
 * bila pemanggil tidak memberi penerjemah (dashboard, API, tes), jadi teksnya tetap satu sumber.
 */
export const ID_BOOKING_T = createTranslator({
  locale: "id",
  messages: { booking },
  namespace: "booking",
}) as unknown as BookingT;

/** "90" -> "1 jam 30 menit", sama dengan formatDuration di src/lib/format.ts untuk id. */
export function bookingDuration(minutes: number, t: BookingT = ID_BOOKING_T): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return t("duration.minutes", { minutes: rest });
  if (rest === 0) return t("duration.hours", { hours });
  return t("duration.hoursMinutes", { hours, minutes: rest });
}
