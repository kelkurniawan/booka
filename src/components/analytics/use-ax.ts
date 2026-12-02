import { useLocale, useTranslations } from "next-intl";

import type { Ax, Tx } from "@/lib/analytics/ax";

/**
 * Konteks teks analitik untuk komponen (server sinkron maupun klien): penerjemah namespace `analytics`
 * dan bahasa merchant, diteruskan ke fungsi murni di src/lib/analytics.
 */
export function useAx(): Ax {
  const t = useTranslations("analytics");
  const locale = useLocale();
  return { t: t as unknown as Tx, locale };
}
