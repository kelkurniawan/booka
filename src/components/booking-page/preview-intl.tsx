import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";

import { idVisitorMessages } from "../../../messages/id/visitor";

/**
 * Pratinjau komponen halaman pengunjung di dashboard (halaman, tautan, promosi, staf). Bahasa
 * dashboard bisa zh atau ja, sedangkan katalog pengunjung hanya id dan en: pratinjau selalu id.
 * Provider ini menimpa katalog dashboard di dalamnya, jadi hanya membungkus komponen pengunjung.
 */
export function VisitorPreviewIntl({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="id" messages={idVisitorMessages} timeZone="Asia/Jakarta">
      {children}
    </NextIntlClientProvider>
  );
}
