"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { REMINDER_TIERS } from "@/lib/notify/reminder-plan";
import { ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { MerchantSettings, SubscriptionTier } from "@/types/database";

import { updateReminderSettings, type BookingSettingsState } from "./booking-settings-actions";
import { SaveFooter, type SettingsAction } from "./customer-policy-form";

type Settings = Pick<
  MerchantSettings,
  "reminder_whatsapp" | "reminder_email" | "reminder_push" | "reminder_day_before" | "reminder_same_day"
>;

const INITIAL: BookingSettingsState = { status: "idle" };

// Label dan petunjuk dibaca dari katalog lewat kunci; "WhatsApp" dan "Email" nama merek/umum yang sama di semua bahasa.
const CHANNELS = [
  { name: "reminder_whatsapp", label: "WhatsApp", hintKey: "whatsappHint" },
  { name: "reminder_email", label: "Email", hintKey: "emailHint" },
  { name: "reminder_push", labelKey: "pushLabel", hintKey: "pushHint" },
] as const;

export function ReminderSettingsForm({
  settings,
  tier,
  whatsappConfigured,
  action = updateReminderSettings,
}: {
  settings: Settings;
  tier: SubscriptionTier;
  /** false = gateway WhatsApp belum dipasang: kanal tampil "Segera hadir". */
  whatsappConfigured: boolean;
  action?: SettingsAction;
}) {
  const t = useTranslations("settings.reminders");
  const [state, formAction] = useActionState(action, INITIAL);
  const [dayBefore, setDayBefore] = useState(settings.reminder_day_before);
  const [sameDay, setSameDay] = useState(settings.reminder_same_day);
  const allowed = REMINDER_TIERS.includes(tier);

  return (
    <Card className="max-w-lg" data-tour="settings-reminders">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="flex flex-col gap-5">
          {!allowed ? (
            <p className="text-muted-foreground text-sm">
              {t("tierNote")}{" "}
              <Link href={ROUTES.billing} className="text-foreground underline underline-offset-4">
                {t("viewPlans")}
              </Link>
            </p>
          ) : null}

          {CHANNELS.map((c) => {
            const soon = c.name === "reminder_whatsapp" && !whatsappConfigured;
            return (
              <div key={c.name} className="flex min-h-11 items-start justify-between gap-4">
                <label htmlFor={c.name} className="flex flex-col gap-0.5 text-sm">
                  <span className="flex items-center gap-2 font-medium">
                    {"label" in c ? c.label : t(c.labelKey)}
                    {soon ? <Badge variant="secondary">{t("comingSoon")}</Badge> : null}
                  </span>
                  <span className="text-muted-foreground">{soon ? t("whatsappComingSoon") : t(c.hintKey)}</span>
                </label>
                {/* Switch nonaktif tidak ikut terkirim, jadi tersimpan false. */}
                <Switch
                  id={c.name}
                  name={c.name}
                  defaultChecked={soon ? false : settings[c.name]}
                  disabled={!allowed || soon}
                />
              </div>
            );
          })}

          <fieldset className="flex flex-col gap-2" disabled={!allowed}>
            <legend className="text-sm font-medium">{t("scheduleLegend")}</legend>
            <div className="flex flex-wrap gap-2">
              <Toggle name="reminder_day_before" label={t("dayBefore")} on={dayBefore} onChange={setDayBefore} />
              <Toggle name="reminder_same_day" label={t("sameDay")} on={sameDay} onChange={setSameDay} />
            </div>
          </fieldset>

          <SaveFooter state={state} disabled={!allowed} />
        </form>
      </CardContent>
    </Card>
  );
}

function Toggle({ name, label, on, onChange }: { name: string; label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <>
      {on ? <input type="hidden" name={name} value="on" /> : null}
      <button
        type="button"
        aria-pressed={on}
        onClick={() => onChange(!on)}
        className={cn(
          "min-h-11 rounded-md border px-3 text-sm disabled:cursor-not-allowed disabled:opacity-50",
          on ? "border-foreground bg-foreground text-background" : "bg-background",
        )}
      >
        {label}
      </button>
    </>
  );
}
