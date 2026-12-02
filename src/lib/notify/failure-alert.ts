import * as Sentry from "@sentry/nextjs";

import type { NotificationChannel, NotificationKind } from "@/types/database";

type Capture = (message: string, context: { level: "warning"; tags: Record<string, string> }) => void;

/** Peringatan Sentry saat pengiriman gagal; reason adapter tidak pernah memuat data penerima. */
export function reportSendFailure(
  input: { channel: NotificationChannel; kind: NotificationKind; reason: string },
  capture: Capture = Sentry.captureMessage,
): void {
  // Push gagal biasanya langganan mati di HP pelanggan, bukan penyedia rusak.
  if (input.channel === "PUSH") return;
  capture("[notify] gagal mengirim", {
    level: "warning",
    tags: {
      channel: input.channel,
      kind: input.kind,
      provider: input.reason.split(/[\s:]/)[0],
      reason: input.reason.slice(0, 200),
    },
  });
}
