import type { BookingsT } from "./booking-text";
import type { NotificationChannel, NotificationKind, NotificationStatus } from "@/types/database";

/** Satu baris riwayat pesan untuk BookingTimeline, mis. "Konfirmasi ke pelanggan lewat WhatsApp, terkirim". */
export function notificationLabel(
  t: BookingsT,
  kind: NotificationKind,
  channel: NotificationChannel,
  status: NotificationStatus,
): string {
  return t("notif.line", {
    kind: t(`notif.kind.${kind}`),
    channel: t(`notif.channel.${channel}`),
    status: t(`notif.status.${status}`),
  });
}
