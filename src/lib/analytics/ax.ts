import { createTranslator } from "use-intl/core";

import { LOCALE_TAG, type Locale } from "@/i18n/locales";

import analytics from "../../../messages/id/analytics.json";

/** Penerjemah namespace `analytics`; kunci bertitik, nilai ICU. Bentuk longgar supaya fungsi murni tidak bergantung pada React. */
export type Tx = (key: string, values?: Record<string, string | number>) => string;

/** Konteks teks fungsi murni analitik: penerjemah dan bahasa (angka dan tanggal mengikuti bahasa merchant). */
export type Ax = { t: Tx; locale: Locale };

export const tagOf = (ax: Ax) => LOCALE_TAG[ax.locale];

/**
 * Bawaan Indonesia untuk pemanggil tanpa konteks render (tes, ekspor CSV). Komponen dan bagian halaman
 * selalu meneruskan Ax bahasa merchant dari useAx() atau getAx().
 */
export const ID_AX: Ax = {
  t: createTranslator({ locale: "id", messages: { analytics } as never, namespace: "analytics" as never }) as unknown as Tx,
  locale: "id",
};
