import { Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import type { VisitorLocale } from "@/i18n/locales";
import { groupSlotsByPeriod } from "@/lib/booking/schedule";
import { remainingLabel } from "@/lib/booking/reservation";
import type { FreeSlot } from "@/lib/booking/slots";
import { formatCalendarDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/** `remaining` hanya terisi untuk layanan reservasi mode meja. */
export type PickerSlot = FreeSlot & { remaining?: number | null };

export type TimeSlotState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "empty"; nextDate: string | null }
  | { kind: "ready"; slots: PickerSlot[] };

export function TimeSlotPicker({
  state,
  selected,
  onSelect,
  onRetry,
  onPickDate,
}: {
  state: TimeSlotState;
  /** startUtc slot terpilih. */
  selected: string | null;
  onSelect: (slot: PickerSlot) => void;
  onRetry: () => void;
  onPickDate: (dateISO: string) => void;
}) {
  const tb = useTranslations("booking");
  const t = useTranslations("booking.schedule");
  const locale = useLocale() as VisitorLocale;
  return (
    <div className="flex flex-col gap-3">
      <div aria-live="polite" className="flex flex-col gap-3">
        {state.kind === "idle" ? (
          <p className="text-muted-foreground text-sm">{tb("flow.pickDateFirst")}</p>
        ) : null}
        {state.kind === "loading" ? (
          <p className="text-muted-foreground text-sm">{t("loading")}</p>
        ) : null}
        {state.kind === "error" ? (
          <div className="flex flex-col items-start gap-2">
            <p className="font-medium">{t("error")}</p>
            <p className="text-muted-foreground text-sm">{t("checkConnection")}</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={onRetry}>
              {t("retry")}
            </Button>
          </div>
        ) : null}
        {state.kind === "empty" ? (
          <div className="flex flex-col items-start gap-2">
            <p className="font-medium">{t("full")}</p>
            {state.nextDate ? (
              <>
                <p className="text-muted-foreground text-sm">
                  {t("nextOpen", { date: formatCalendarDate(state.nextDate, locale) })}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => onPickDate(state.nextDate as string)}
                >
                  {tb("flow.viewDate", { date: formatCalendarDate(state.nextDate, locale) })}
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      {state.kind === "ready" ? (
        <>
          {groupSlotsByPeriod(state.slots).map(({ period, slots }) => (
            <fieldset key={period} className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">{t(`period.${period}`)}</legend>
              <div className="grid grid-cols-3 gap-2">
                {slots.map((slot) => {
                  const checked = selected === slot.startUtc;
                  const sisa = remainingLabel(slot.remaining ?? null, tb);
                  return (
                    <label
                      key={slot.startUtc}
                      className={cn(
                        "relative flex min-h-11 cursor-pointer flex-col items-center justify-center text-sm has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                        checked ? "border-primary bg-primary text-primary-foreground border-2 font-medium" : "border-border bg-card border",
                      )}
                      style={{ borderRadius: "var(--radius)" }}
                    >
                      <input
                        type="radio"
                        name="jam"
                        className="sr-only"
                        value={slot.startUtc}
                        checked={checked}
                        onChange={() => onSelect(slot)}
                        aria-label={
                          sisa
                            ? t("slotAria", { time: slot.label.replace(":", "."), remaining: sisa.toLowerCase() })
                            : undefined
                        }
                      />
                      <span className="flex items-center gap-1">
                        {checked ? <Check aria-hidden className="size-3.5" /> : null}
                        {slot.label}
                      </span>
                      {sisa ? <span className="text-xs">{sisa}</span> : null}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <p className="text-muted-foreground text-xs">{t("timeZone")}</p>
        </>
      ) : null}
    </div>
  );
}
