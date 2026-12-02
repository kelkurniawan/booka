import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/layout/page-header";

import { PromoTabs } from "./promo-tabs";

export default async function PromosiLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations("promo.layout");
  return (
    <>
      <PageHeader title={t("title")} />
      <PromoTabs />
      {children}
    </>
  );
}
