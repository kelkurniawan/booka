import { useLocale, useTranslations } from "next-intl";

import type { Locale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import type { NotificationKind } from "@/types/database";

import type { BookingListItem } from "./booking-state";
import type { BookingsT } from "./booking-text";
import { notificationLabel } from "./notification-history";

export type TimelineNotification = {
  kind: NotificationKind;
  channel: string;
  status: string;
  created_at: string;
};

type Entry = { at: string; text: string };

/** Peristiwa dari kolom booking digabung dengan pesan terkirim, urut waktu. */
function buildEntries(t: BookingsT, b: BookingListItem, notifications: TimelineNotification[]): Entry[] {
  const entries: Entry[] = [
    { at: b.created_at, text: b.source === "MANUAL" ? t("timeline.manual") : t("timeline.viaPage") },
  ];
  if (b.paid_at) entries.push({ at: b.paid_at, text: b.amount_due_now > 0 && b.amount_due_on_site > 0 ? t("timeline.dpPaid") : t("timeline.paidOnline") });
  if (b.paid_on_site_at) {
    entries.push({
      at: b.paid_on_site_at,
      text: b.paid_on_site_method
        ? t("timeline.paidOnSiteWith", { method: t(`method.${b.paid_on_site_method}`) })
        : t("timeline.paidOnSite"),
    });
  }
  if (b.attended_at) entries.push({ at: b.attended_at, text: t("timeline.attended") });
  if (b.no_show_at) entries.push({ at: b.no_show_at, text: t("timeline.noShow") });
  if (b.cancelled_at) entries.push({ at: b.cancelled_at, text: b.cancel_reason ? t("timeline.cancelledWithReason", { reason: b.cancel_reason }) : t("timeline.cancelled") });
  for (const n of notifications) {
    entries.push({
      at: n.created_at,
      text: notificationLabel(t, n.kind, n.channel as "EMAIL" | "WHATSAPP", n.status as "SENT" | "PENDING" | "FAILED" | "SKIPPED"),
    });
  }
  return entries.sort((a, c) => Date.parse(a.at) - Date.parse(c.at));
}

/** Riwayat booking. `notifications` null berarti riwayat pesan gagal dimuat. */
export function BookingTimeline({
  booking,
  notifications,
}: {
  booking: BookingListItem;
  notifications: TimelineNotification[] | null;
}) {
  const t = useTranslations("bookings");
  const locale = useLocale() as Locale;
  const entries = buildEntries(t, booking, notifications ?? []);
  return (
    <section aria-labelledby="booking-timeline-title" className="flex flex-col gap-2">
      <h3 id="booking-timeline-title" className="text-sm font-semibold">
        {t("timeline.title")}
      </h3>
      <ol className="flex flex-col gap-2.5 border-l pl-3 text-sm">
        {entries.map((e, i) => (
          <li key={i}>
            <p>{e.text}</p>
            <p className="text-muted-foreground text-xs">{formatDateTime(e.at, locale)}</p>
          </li>
        ))}
      </ol>
      {notifications === null ? <p className="text-muted-foreground text-sm">{t("timeline.loadFailed")}</p> : null}
    </section>
  );
}
