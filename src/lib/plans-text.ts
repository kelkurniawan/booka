import { STARTER_MONTHLY_TRANSACTIONS, type Plan } from "@/lib/plans";

/** Penerjemah namespace `billing` (getTranslations, useTranslations, atau createTranslator); kunci dilonggarkan karena dinamis. */
export type BillingT = (key: never, values?: never) => string;
type Loose = (key: string, values?: Record<string, string | number>) => string;

/**
 * Teks paket untuk merchant, dari katalog `billing.plans.*`. `PLANS` di plans.ts tetap
 * Indonesia untuk landing dan halaman pengunjung; di sini kunci katalog diturunkan dari
 * `tier` dan urutan fitur (mulai 1), jadi tes memeriksa jumlah fiturnya sama.
 */
export function planText(t: BillingT, plan: Plan) {
  const l = t as unknown as Loose;
  const base = `plans.${plan.tier}`;
  return {
    name: l(`${base}.name`),
    price: l(`${base}.price`),
    period: l(`${base}.period`),
    audience: l(`${base}.audience`),
    features: plan.features.map((feature, i) => ({
      label: l(`${base}.features.${i + 1}`, { n: STARTER_MONTHLY_TRANSACTIONS }),
      comingSoon: feature.comingSoon === true,
    })),
  };
}

/** Catatan masa awal gratis dan label "Segera hadir" dalam bahasa merchant. */
export const earlyAccessText = (t: BillingT) => {
  const l = t as unknown as Loose;
  return { note: l("earlyAccessNote"), detail: l("earlyAccessDetail"), comingSoon: l("comingSoon") };
};
