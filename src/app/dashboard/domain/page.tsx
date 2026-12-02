import type { Metadata } from "next";
import Link from "next/link";
import { Globe } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { requireMerchant } from "@/lib/auth/session";
import { vercelConfig } from "@/lib/domains/config";
import { ownershipRecord } from "@/lib/domains/ownership";
import { apexOf, dnsInstruction } from "@/lib/domains/vercel";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

import { DomainManager } from "./domain-manager";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("domain.page"))("title") };
}

export default async function DomainPage() {
  const [{ user, merchant }, t] = await Promise.all([requireMerchant(), getTranslations("domain.page")]);

  if (merchant.subscription_tier !== "STUDIO") {
    return (
      <>
        <PageHeader title={t("title")} description={t("lockedDescription")} />
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Globe />
            </EmptyMedia>
            <EmptyTitle>{t("studioTitle")}</EmptyTitle>
            <EmptyDescription>{t("studioBody")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link href={ROUTES.billing}>{t("viewStudio")}</Link>
            </Button>
          </EmptyContent>
        </Empty>
      </>
    );
  }

  const supabase = await createClient();
  const { data: row } = await supabase
    .from("merchant_domains")
    .select("domain, status, verification_token")
    .eq("merchant_id", user.id)
    .maybeSingle();

  // Nama record ditampilkan relatif terhadap domain utama, seperti yang
  // diminta kebanyakan panel DNS ("booking", bukan "booking.salon.id").
  const relative = (fqdn: string, apex: string) =>
    fqdn === apex ? "@" : fqdn.slice(0, -(apex.length + 1));
  const records = row
    ? (() => {
        const apex = apexOf(row.domain);
        const txt = ownershipRecord(row.domain, row.verification_token);
        return [dnsInstruction(row.domain), { ...txt, name: relative(txt.name, apex) }];
      })()
    : [];

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {vercelConfig() ? null : (
        <Alert>
          <AlertTitle>{t("notEnabledTitle")}</AlertTitle>
          <AlertDescription>{t("notEnabledBody")}</AlertDescription>
        </Alert>
      )}
      <DomainManager
        domain={row?.domain ?? null}
        status={row?.status ?? null}
        records={records}
        username={merchant.username}
      />
    </>
  );
}
