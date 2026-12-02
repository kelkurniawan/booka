import Link from "next/link";
import { Megaphone } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { EARLY_ACCESS_FREE } from "@/lib/plans";
import { ROUTES } from "@/lib/routes";

/** Ajakan upgrade untuk merchant Starter; dipakai tab Banner dan Voucher. */
export async function PromoUpsell() {
  const t = await getTranslations("promo.upsell");
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Megaphone />
        </EmptyMedia>
        <EmptyTitle>{t("title")}</EmptyTitle>
        <EmptyDescription>
          {t("description")}
          {EARLY_ACCESS_FREE ? t("early") : null}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild>
          <Link href={ROUTES.billing}>{t("cta")}</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
