import { idMessages } from "../../messages/id";

import type { Locale } from "./locales";

/**
 * Namespace wilayah merchant: wajib ada di keempat bahasa dengan kunci identik (messages.test.ts),
 * dimuat request.ts dan dikirim ke klien oleh layout dashboard dan onboarding. Diturunkan dari
 * messages/id/index.ts; namespace baru ditambahkan di sana, bukan di sini.
 */
export const MERCHANT_NAMESPACES = Object.keys(idMessages) as (keyof typeof idMessages)[];

/** Katalog messages/<locale>/<namespace>.json, dikelompokkan per namespace seperti yang dibaca next-intl. */
export async function loadMessages(
  locale: Locale,
  namespaces: readonly string[],
): Promise<Record<string, unknown>> {
  const entries = await Promise.all(
    namespaces.map(
      async (namespace) => [namespace, (await import(`../../messages/${locale}/${namespace}.json`)).default] as const,
    ),
  );
  return Object.fromEntries(entries);
}
