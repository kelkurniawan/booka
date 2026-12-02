import type { Metadata } from "next";
import { Check, MessageCircle } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireMerchant } from "@/lib/auth/session";
import { clientEnv } from "@/lib/env/client";
import { EARLY_ACCESS_FREE, PLANS } from "@/lib/plans";
import { earlyAccessText, planText } from "@/lib/plans-text";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("billing"))("title") };
}

export default async function BillingPage() {
  // requireMerchant() dibungkus cache() -- dashboard/layout.tsx sudah
  // memanggilnya di render pass yang sama, jadi baris ini TIDAK menambah
  // round-trip auth atau query merchants baru. subscription_tier sudah ada
  // di hasilnya, jadi query merchants terpisah yang dulu ada di sini
  // dihapus.
  const [{ merchant }, t] = await Promise.all([requireMerchant(), getTranslations("billing")]);
  const supabase = await createClient();

  // Angka kuota diambil dari fungsi yang sama dengan yang dipakai trigger
  // penegak batas -- lihat src/app/dashboard/page.tsx.
  const quotaResult = await supabase.rpc("my_quota_usage");

  const early = earlyAccessText(t);
  const tier = merchant.subscription_tier;
  const quotaRow = quotaResult.data?.[0];
  const used = quotaRow?.used ?? 0;
  const quota = quotaRow?.quota ?? null;
  const quotaFull = quota !== null && used >= quota;

  // Nomor WhatsApp tim Marky -- opsional, tombol upgrade disembunyikan kalau
  // tidak diisi supaya tidak pernah menampilkan tautan yang rusak.
  const supportWhatsappDigits = (clientEnv().supportWhatsapp ?? "").replace(/\D/g, "");
  const waLink = supportWhatsappDigits
    ? `https://wa.me/${supportWhatsappDigits}?text=${encodeURIComponent(
        `Halo, saya mau tanya soal upgrade paket Marky. Paket saya saat ini: ${tier}.`,
      )}`
    : null;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
      />

      {EARLY_ACCESS_FREE ? (
        <Card>
          <CardHeader>
            <CardTitle>{early.note}</CardTitle>
            <CardDescription>
              {t("earlyAccess", { detail: early.detail })}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("usage.title")}</CardTitle>
          <CardDescription>
            {quota === null
              ? t("usage.unlimited")
              : t("usage.resets")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-2xl font-semibold">
            {quota === null ? t("usage.count", { used }) : t("usage.countOfQuota", { used, quota })}
          </p>
          {quotaFull ? (
            <p className="text-destructive mt-1 text-sm">
              {t("usage.full")}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3" data-tour="billing-plans">
        {PLANS.map((source) => {
          const plan = { ...source, ...planText(t, source) };
          return (
          <Card
            key={plan.tier}
            className={plan.tier === tier ? "border-foreground border-2" : undefined}
          >
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                {plan.name}
                {plan.tier === tier ? <Badge>{t("currentPlan")}</Badge> : null}
              </CardTitle>
              <CardDescription>
                <span className="text-foreground text-2xl font-semibold">{plan.price}</span>{" "}
                <span className="text-xs">{plan.period}</span>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-2 text-sm">
                {plan.features.map((feature) => (
                  <li
                    key={feature.label}
                    className={feature.comingSoon ? "text-muted-foreground flex gap-2" : "flex gap-2"}
                  >
                    <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      {feature.label}
                      {feature.comingSoon ? (
                        <Badge variant="outline" className="ml-1.5">
                          {early.comingSoon}
                        </Badge>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          );
        })}
      </div>

      {waLink ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("change.title")}</CardTitle>
            <CardDescription>{t("change.description")}</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button asChild>
              <a href={waLink} target="_blank" rel="noopener noreferrer">
                <MessageCircle /> {t("change.contact")}
              </a>
            </Button>
          </CardFooter>
        </Card>
      ) : null}
    </>
  );
}
