import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EARLY_ACCESS_FREE } from "@/lib/plans";
import { ROUTES, sanitizeRedirect } from "@/lib/routes";

import { SignUpForm } from "./sign-up-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.signUp");
  return { title: t("metaTitle") };
}

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const t = await getTranslations("auth.signUp");
  // Merchant yang datang dari kolom klaim tautan di halaman depan membawa
  // `?next=/onboarding?u=…`; sisanya langsung ke onboarding.
  const next = sanitizeRedirect(params.next ?? null, ROUTES.onboarding);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>
          {EARLY_ACCESS_FREE ? t("descriptionFree") : t("descriptionQuota")}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <SignUpForm next={next} />

        <p className="text-muted-foreground text-center text-sm">
          {t("haveAccount")}{" "}
          <Link
            href={ROUTES.login}
            className="text-foreground underline underline-offset-4"
          >
            {t("loginLink")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
