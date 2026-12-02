import type { Locale } from "./locales";

/**
 * Namespace wilayah merchant: wajib ada di keempat bahasa dengan kunci identik (messages.test.ts),
 * dimuat request.ts dan dikirim ke klien oleh layout dashboard dan onboarding. Tiap task area
 * menambahkan namespace-nya di sini.
 */
export const MERCHANT_NAMESPACES: readonly string[] = ["common", "settings"];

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
