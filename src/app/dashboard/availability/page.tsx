import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/layout/page-header";
import { getSessionUser } from "@/lib/auth/session";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

import { ALL_DAYS, DAY_KEYS } from "./availability-state";
import { DayCard } from "./day-card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("availability");
  return { title: t("title") };
}

export default async function AvailabilityPage() {
  // getSessionUser() dibungkus cache() -- dashboard/layout.tsx sudah
  // memanggilnya (lewat requireMerchant()) di render pass yang sama, jadi
  // baris ini TIDAK menambah round-trip auth baru. Halaman ini tidak butuh
  // data merchant sama sekali, cuma user.id.
  const t = await getTranslations("availability");
  const user = await getSessionUser();
  if (!user) {
    redirect(ROUTES.login);
  }
  const supabase = await createClient();

  const { data } = await supabase
    .from("availability")
    .select("*")
    .eq("merchant_id", user.id)
    .order("day_of_week", { ascending: true })
    .order("start_time", { ascending: true });

  const slots = data ?? [];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
      />
      <div className="grid gap-4 md:grid-cols-2" data-tour="hours-days">
        {ALL_DAYS.map((day) => (
          <DayCard
            key={day}
            day={day}
            label={t(`days.${DAY_KEYS[day]}`)}
            slots={slots.filter((slot) => slot.day_of_week === day)}
          />
        ))}
      </div>
    </>
  );
}
