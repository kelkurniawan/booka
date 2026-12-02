"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/lib/routes";
import { buttonContrast } from "@/lib/theme/contrast";
import type { ResolvedTheme } from "@/lib/theme/types";
import type { ButtonStyle } from "@/types/database";

const GAYA: ButtonStyle[] = ["FILLED", "OUTLINE", "SOFT"];

export function ButtonStyleField({
  value,
  locked,
  theme,
  onChange,
}: {
  value: ButtonStyle;
  locked: boolean;
  theme: ResolvedTheme;
  onChange: (value: ButtonStyle) => void;
}) {
  const t = useTranslations("page.buttonStyle");
  const tp = useTranslations("page");
  const tv = useTranslations("validation");
  const contrast = buttonContrast(theme);
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        {t("title")}
        {locked ? (
          <Link href={ROUTES.billing} className="inline-flex items-center gap-1">
            <Badge variant="secondary" className="gap-1">
              <Lock className="size-3" />
              {tp("pro")}
            </Badge>
          </Link>
        ) : null}
      </h2>
      <div className="flex gap-2">
        {GAYA.map((gaya) => (
          <Button
            key={gaya}
            type="button"
            className="min-h-11"
            variant={value === gaya ? "default" : "outline"}
            aria-pressed={value === gaya}
            disabled={locked && gaya !== "FILLED"}
            onClick={() => onChange(gaya)}
          >
            {t(gaya)}
          </Button>
        ))}
      </div>
      <p role="status" className="text-muted-foreground text-xs">
        {tv(`contrast.${contrast.kind}`, { ratio: contrast.ratio })}
      </p>
    </section>
  );
}
