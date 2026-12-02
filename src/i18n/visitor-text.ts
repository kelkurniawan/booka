import { createTranslator } from "use-intl/core";

import enInvoiceDoc from "../../messages/en/invoiceDoc.json";
import enOrder from "../../messages/en/order.json";
import idInvoiceDoc from "../../messages/id/invoiceDoc.json";
import idOrder from "../../messages/id/order.json";

import type { VisitorLocale } from "./locales";

const CATALOG = {
  id: { order: idOrder, invoiceDoc: idInvoiceDoc },
  en: { order: enOrder, invoiceDoc: enInvoiceDoc },
} as const;

/**
 * Penerjemah dengan bahasa eksplisit untuk kode murni (dokumen invoice, kebijakan, kontak). Bahasa
 * dokumen tidak selalu bahasa permintaan: invoice di dashboard mengikuti `bookings.locale`, padahal
 * dashboard bisa zh/ja yang tidak memuat katalog pengunjung. Juga jalan di tes tanpa runtime Next.
 */
export const invoiceDocText = (locale: VisitorLocale) =>
  createTranslator({ locale, messages: CATALOG[locale] as typeof CATALOG.id, namespace: "invoiceDoc" });

export const orderText = (locale: VisitorLocale) =>
  createTranslator({ locale, messages: CATALOG[locale] as typeof CATALOG.id, namespace: "order" });

export type InvoiceDocText = ReturnType<typeof invoiceDocText>;
