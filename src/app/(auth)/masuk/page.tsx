import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ROUTES, sanitizeRedirect } from "@/lib/routes";

import { SignInForm } from "./sign-in-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.signIn");
  return { title: t("metaTitle") };
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const t = await getTranslations("auth.signIn");
  const next = sanitizeRedirect(params.next ?? null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {params.error === "oauth" ? (
          <Alert variant="destructive">
            <AlertDescription>{t("oauthError")}</AlertDescription>
          </Alert>
        ) : null}

        <SignInForm next={next} />

        <p className="text-muted-foreground text-center text-sm">
          {t("noAccount")}{" "}
          <Link
            href={ROUTES.signup}
            className="text-foreground underline underline-offset-4"
          >
            {t("signupLink")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
