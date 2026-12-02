import Link from "next/link";
import { useTranslations } from "next-intl";

import type { VisitorLocale } from "@/i18n/locales";
import { formatLongDate } from "@/lib/format";
import { ROUTES } from "@/lib/routes";

import type { ReminderView } from "./booking-status-view";

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Jumat, 20 November" / "Friday, November 20" (tanpa tahun). */
const hari = (value: string | Date, locale: VisitorLocale) => formatLongDate(value, locale).replace(/,? \d{4}$/, "");

export function ReminderSummary({ locale, token, startISO, reminders }: {
  locale: VisitorLocale; token: string; startISO: string; reminders: ReminderView;
}) {
  const t = useTranslations("order.reminder");
  const { channelsOffered: offered, offsets } = reminders;
  const rows = [
    offered.whatsapp ? { label: t("whatsapp"), on: reminders.whatsapp } : null,
    offered.email ? { label: t("email"), on: reminders.email } : null,
    offered.push ? { label: t("push"), on: reminders.push } : null,
  ].filter((row) => row !== null);

  const days = [
    offsets.dayBefore ? hari(new Date(Date.parse(startISO) - DAY_MS), locale) : null,
    offsets.sameDay ? hari(startISO, locale) : null,
  ].filter((day) => day !== null);
  const anyChannel = rows.some((row) => row.on);
  // offsets sudah dipangkas ke yang masih terjangkau (reachableOffsets).
  const schedule =
    days.length === 0
      ? t("notSent")
      : !anyChannel
        ? t("none")
        : days.length === 1
          ? t("sentOne", { day: days[0] })
          : t("sentTwo", { first: days[0], second: days[1] });

  return (
    <section className="border-border bg-card flex flex-col gap-3 rounded-[var(--radius)] border p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-medium">{t("title")}</h2>
        <Link
          href={ROUTES.bookingReminders(token)}
          className="inline-flex min-h-11 items-center text-sm underline underline-offset-4"
        >
          {t("manage")}
        </Link>
      </div>
      <dl className="flex flex-col gap-2 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="font-medium">{row.on ? t("on") : t("off")}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground text-sm text-pretty">{schedule}</p>
    </section>
  );
}
