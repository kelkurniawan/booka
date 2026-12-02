import { idMessages } from "../../messages/id";
import { idVisitorMessages } from "../../messages/id/visitor";

import type { Locale } from "./locales";

/**
 * Namespace wilayah merchant: wajib ada di keempat bahasa dengan kunci identik (messages.test.ts),
 * dimuat request.ts dan dikirim ke klien oleh layout dashboard dan onboarding. Diturunkan dari
 * messages/id/index.ts; namespace baru ditambahkan di sana, bukan di sini.
 */
export const MERCHANT_NAMESPACES = Object.keys(idMessages) as (keyof typeof idMessages)[];

/**
 * Namespace wilayah pengunjung: hanya id dan en (messages.test.ts), dikirim ke klien oleh root layout.
 * Diturunkan dari messages/id/visitor.ts; namespace baru ditambahkan di sana.
 */
export const VISITOR_NAMESPACES = Object.keys(idVisitorMessages) as (keyof typeof idVisitorMessages)[];

/**
 * Katalog pemasaran: besar dan hanya dipakai grup (marketing), yang mengirim `landing` ke klien lewat
 * providernya sendiri. Root layout tidak mengirimnya, supaya halaman booking tidak ikut menanggungnya.
 */
const MARKETING_NAMESPACES: readonly string[] = ["landing", "industries"];
export const CLIENT_VISITOR_NAMESPACES = VISITOR_NAMESPACES.filter((n) => !MARKETING_NAMESPACES.includes(n));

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
