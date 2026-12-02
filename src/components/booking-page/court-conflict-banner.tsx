import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";

/** Lapangan diambil orang lain saat submit (BK070). Papan L2, keadaan "taken". */
export function CourtConflictBanner({
  takenName,
  alt,
  onUseAlt,
  onPickOtherTime,
}: {
  takenName: string;
  alt: { id: string; name: string } | null;
  onUseAlt: (courtId: string) => void;
  onPickOtherTime: () => void;
}) {
  const t = useTranslations("booking.court");
  return (
    <div
      role="alert"
      className="bg-muted border-border flex flex-col gap-2 border-2 p-3"
      style={{ borderRadius: "var(--radius)" }}
    >
      <strong>
        {alt ? t("takenAlt", { court: takenName }) : t("takenNone", { court: takenName })}
      </strong>
      {alt ? (
        <span className="text-sm">{t("altFree", { court: alt.name })}</span>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {alt ? (
          <Button type="button" className="min-h-11" onClick={() => onUseAlt(alt.id)}>
            {t("useAlt", { court: alt.name })}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" className="min-h-11" onClick={onPickOtherTime}>
          {t("otherTime")}
        </Button>
      </div>
    </div>
  );
}
