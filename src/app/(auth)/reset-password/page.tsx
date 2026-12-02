import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

import { ResetPasswordForm } from "./reset-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.reset");
  return { title: t("metaTitle") };
}

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  const t = await getTranslations("auth.reset");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Halaman ini sengaja tidak masuk daftar rute terproteksi di proxy: merchant
  // yang belum menyelesaikan onboarding tetap harus bisa mengganti password
  // tanpa dibelokkan ke /onboarding lebih dulu.
  if (!user) {
    redirect(ROUTES.forgotPassword);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <ResetPasswordForm />

        <p className="text-muted-foreground text-center text-sm">
          {t("change")}{" "}
          <Link
            href={ROUTES.dashboard}
            className="text-foreground underline underline-offset-4"
          >
            {t("backDashboard")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
