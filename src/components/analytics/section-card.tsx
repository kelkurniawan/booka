import type { ReactNode } from "react";

import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

/**
 * Bingkai kartu analitik (monokrom). `filterOn` menampilkan catatan untuk bagian yang
 * tidak kena saringan layanan; `empty` mengganti isi dengan kalimat kosong kartu itu.
 */
export function SectionCard({
  id,
  title,
  sub,
  aside,
  filterOn = false,
  empty,
  note,
  className,
  children,
}: {
  id: string;
  title: string;
  sub?: ReactNode;
  aside?: ReactNode;
  filterOn?: boolean;
  empty?: ReactNode;
  note?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const t = useTranslations("analytics.card");
  return (
    <section aria-labelledby={id} className={cn("bg-card text-card-foreground flex min-w-0 flex-col gap-3 rounded-xl border p-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <h3 id={id} className="text-sm font-semibold">{title}</h3>
          {sub ? <p className="text-muted-foreground text-xs">{sub}</p> : null}
          {filterOn ? <p className="text-muted-foreground text-xs">{t("notFiltered")}</p> : null}
        </div>
        {aside}
      </div>
      {empty ? <div className="text-muted-foreground text-sm">{empty}</div> : children}
      {note ? <p className="text-muted-foreground text-xs">{note}</p> : null}
    </section>
  );
}
