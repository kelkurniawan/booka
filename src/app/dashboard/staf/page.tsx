import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/layout/page-header";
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
import { ROUTES } from "@/lib/routes";
import { themeToCssVars } from "@/lib/theme/css";
import { resolveTheme } from "@/lib/theme/resolve";
import { createClient } from "@/lib/supabase/server";

import { StaffManager } from "./staff-manager";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("staff");
  return { title: t("title") };
}

export default async function StaffPage() {
  const { user, merchant } = await requireMerchant();
  const t = await getTranslations("staff");

  if (merchant.subscription_tier !== "STUDIO") {
    return (
      <>
        <PageHeader title={t("title")} description={t("studioOnly.description")} />
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Users />
            </EmptyMedia>
            <EmptyTitle>{t("studioOnly.title")}</EmptyTitle>
            <EmptyDescription>{t("studioOnly.body")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link href={ROUTES.billing}>{t("studioOnly.cta")}</Link>
            </Button>
          </EmptyContent>
        </Empty>
      </>
    );
  }

  const supabase = await createClient();
  const [staffResult, hoursResult, themeResult] = await Promise.all([
    supabase
      .from("staff")
      .select("id, name, is_active, sort_order, role, bio, tags, photo_path, motion_path, show_motion")
      .eq("merchant_id", user.id)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("staff_availability")
      .select("staff_id, day_of_week, start_time, end_time")
      .eq("merchant_id", user.id),
    supabase.from("merchant_themes").select("*").eq("merchant_id", user.id).maybeSingle(),
  ]);

  if (staffResult.error || hoursResult.error || themeResult.error) {
    console.error("[staf] gagal memuat staf", {
      userId: user.id,
      error: staffResult.error ?? hoursResult.error ?? themeResult.error,
    });
    throw new Error(t("loadFailed"));
  }

  const staff = (staffResult.data ?? []).map((member) => ({
    ...member,
    hours: (hoursResult.data ?? [])
      .filter((row) => row.staff_id === member.id)
      .map((row) => ({
        day_of_week: row.day_of_week,
        start_time: row.start_time.slice(0, 5),
        end_time: row.end_time.slice(0, 5),
      })),
  }));

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
      />
      <StaffManager
        staff={staff}
        merchantId={user.id}
        themeStyle={themeToCssVars(resolveTheme(merchant.subscription_tier, themeResult.data))}
      />
    </>
  );
}
