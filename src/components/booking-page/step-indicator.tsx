import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

export function BookingStepIndicator({
  current,
  labels: custom,
}: {
  current: number;
  labels?: readonly string[];
}) {
  const t = useTranslations("booking.steps");
  const labels = custom ?? [t("service"), t("schedule"), t("details")];
  return (
    <ol className="flex items-center gap-2 text-sm" aria-label={t("label")}>
      {labels.map((label, index) => {
        const step = index + 1;
        const active = step === current;
        return (
          <li
            key={label}
            aria-current={active ? "step" : undefined}
            className={cn(
              "flex flex-1 flex-col gap-1 border-t-2 pt-2",
              active ? "border-primary font-medium" : "border-border text-muted-foreground",
            )}
          >
            <span className="text-xs">{t("number", { step })}</span>
            <span>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
