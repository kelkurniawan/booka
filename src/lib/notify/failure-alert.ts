import * as Sentry from "@sentry/nextjs";

import type { NotificationChannel, NotificationKind } from "@/types/database";

type Capture = (message: string, context: { level: "warning"; tags: Record<string, string> }) => void;
type Flush = (timeout: number) => Promise<boolean>;

/** Notifikasi berjalan di `after()`, setelah flush otomatis Sentry di akhir respons. */
const FLUSH_TIMEOUT_MS = 2000;

/** Peringatan Sentry saat email atau WhatsApp gagal, tanpa data penerima. */
export async function reportSendFailure(
  input: { channel: NotificationChannel; kind: NotificationKind; reason: string },
  capture: Capture = Sentry.captureMessage,
  flush: Flush = Sentry.flush,
): Promise<void> {
  // Push gagal biasanya langganan mati di HP pelanggan, bukan penyedia rusak.
  if (input.channel === "PUSH") return;
  // Teks penyedia (body Fonnte, error.message) bisa memuat nomor/email penerima.
  const reason = input.reason
    .replace(/[^\s@]+@[^\s@]+/g, "[email]")
    .replace(/\d[\d\s-]{4,}\d/g, "[angka]")
    .slice(0, 200);
  const provider = reason.split(/[\s:]/)[0];
  capture("[notify] gagal mengirim", {
    level: "warning",
    tags: {
      channel: input.channel,
      kind: input.kind,
      provider: /^[a-z]+$/.test(provider) ? provider : "unknown",
      reason,
    },
  });
  await flush(FLUSH_TIMEOUT_MS);
}
