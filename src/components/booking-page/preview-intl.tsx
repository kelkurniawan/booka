import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";

import booking from "../../../messages/id/booking.json";
import visitorCommon from "../../../messages/id/visitorCommon.json";

// Hanya katalog yang dipakai komponen halaman booking, bukan seluruh katalog pengunjung (landing besar).
const PREVIEW_MESSAGES = { booking, visitorCommon };

/**
 * Pratinjau komponen halaman pengunjung di dashboard (halaman, tautan, promosi, staf). Bahasa
 * dashboard bisa zh atau ja, sedangkan katalog pengunjung hanya id dan en: pratinjau selalu id.
 * Provider ini menimpa katalog dashboard di dalamnya, jadi hanya membungkus komponen pengunjung.
 */
export function VisitorPreviewIntl({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="id" messages={PREVIEW_MESSAGES} timeZone="Asia/Jakarta">
      {children}
    </NextIntlClientProvider>
  );
}
