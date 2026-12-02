import type { VisitorLocale } from "@/i18n/locales";

import en from "../../../messages/en/invoiceDoc.json";
import id from "../../../messages/id/invoiceDoc.json";

// Teks dokumen invoice dan struk ada di katalog `invoiceDoc` dan dibaca A4/struk lewat
// `invoiceDocText(doc.locale)`: dokumen mengikuti bahasanya sendiri, bukan bahasa dashboard.
// Bilah cetak (PrintToolbar) menerima teksnya lewat prop `labels`.

/** Kunci katalog `invoiceDoc` untuk judul dan cap; nilainya di InvoiceDoc tetap semantik. */
export const TITLE_KEY = { Invoice: "title.invoice", Tagihan: "title.bill" } as const;
export const STAMP_KEY = { Lunas: "stamp.paid", "DP dibayar": "stamp.deposit", Dibatalkan: "stamp.cancelled" } as const;

export type PrintToolbarLabels = {
  a4: string;
  "80": string;
  "58": string;
  formatGroup: string;
  back: string;
  print: string;
  pdf: string;
};

/** Teks bilah cetak halaman pengunjung. Langsung dari JSON (tanpa penerjemah) karena dipakai komponen klien. */
export function printLabels(locale: VisitorLocale): PrintToolbarLabels {
  const t = (locale === "en" ? en : id).toolbar;
  return {
    a4: t.a4,
    "80": t.receipt80,
    "58": t.receipt58,
    formatGroup: t.formatGroup,
    back: t.back,
    print: t.print,
    pdf: t.pdf,
  };
}

export const PRINT_LABELS: PrintToolbarLabels = printLabels("id");
