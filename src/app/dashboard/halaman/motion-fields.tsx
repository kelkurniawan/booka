"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { MOTION_LABELS } from "@/lib/theme/motion";
import { cn } from "@/lib/utils";
import type { BackgroundMotion, MotionSpeed } from "@/types/database";

const POLA = Object.keys(MOTION_LABELS) as BackgroundMotion[];
const KECEPATAN: { nilai: MotionSpeed; key: "slow" | "normal" }[] = [
  { nilai: "SLOW", key: "slow" },
  { nilai: "NORMAL", key: "normal" },
];

export function MotionFields({
  motion,
  speed,
  onMotionChange,
  onSpeedChange,
}: {
  motion: BackgroundMotion;
  speed: MotionSpeed;
  onMotionChange: (value: BackgroundMotion) => void;
  onSpeedChange: (value: MotionSpeed) => void;
}) {
  const t = useTranslations("page.motion");
  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label={t("pattern")} className="grid grid-cols-2 gap-2">
        {POLA.map((pola) => (
          <button
            key={pola}
            type="button"
            role="radio"
            aria-checked={motion === pola}
            onClick={() => onMotionChange(pola)}
            className={cn(
              "border-border hover:bg-muted focus-visible:ring-ring/50 flex min-h-11 flex-col gap-0.5 rounded-lg border p-2 text-left outline-none focus-visible:ring-3",
              motion === pola && "ring-ring ring-2",
            )}
          >
            <span className="text-sm font-medium">{t(`patterns.${pola}.label`)}</span>
            <span className="text-muted-foreground text-xs">{t(`patterns.${pola}.hint`)}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t("speed")}</h3>
        <div className="flex gap-2">
          {KECEPATAN.map((k) => (
            <Button
              key={k.nilai}
              type="button"
              className="min-h-11"
              variant={speed === k.nilai ? "default" : "outline"}
              aria-pressed={speed === k.nilai}
              onClick={() => onSpeedChange(k.nilai)}
            >
              {t(k.key)}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-muted-foreground text-xs">
        {t("hint")}
      </p>
    </div>
  );
}
