import type { useTranslations } from "next-intl";

/** Penerjemah namespace `services`: dari getTranslations (server), useTranslations (klien), atau createTranslator (tes). */
export type ServicesT = ReturnType<typeof useTranslations<"services">>;

/** 90 -> "1 jam 30 menit" (padanan formatDuration di src/lib/format.ts, tapi per bahasa). */
export function formatDurationT(t: ServicesT, minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const minutesLeft = minutes % 60;
  if (hours === 0) return t("duration.minutes", { minutes: minutesLeft });
  if (minutesLeft === 0) return t("duration.hours", { hours });
  return t("duration.hoursMinutes", { hours, minutes: minutesLeft });
}

/** 90 -> "1,5 jam" (padanan formatDuration di src/lib/booking/court.ts, tapi per bahasa). */
export const hoursLabel = (t: ServicesT, minutes: number): string =>
  t("duration.decimalHours", { value: minutes / 60 });
