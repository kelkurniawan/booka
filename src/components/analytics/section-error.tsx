import { useTranslations } from "next-intl";

import { SectionCard } from "./section-card";

/** Pengganti satu bagian yang gagal; bagian lain tetap tampil. Muat ulang = URL yang sama. */
export function SectionError({
  id,
  title,
  message,
  retryHref,
}: {
  id: string;
  title: string;
  message?: string;
  retryHref: string;
}) {
  const t = useTranslations("analytics.errors");
  return (
    <SectionCard id={id} title={title}>
      <div role="alert" className="flex flex-col items-start gap-2">
        <p className="text-muted-foreground text-sm">{message ?? t("ANALYTICS_LOAD_FAILED")}</p>
        <a href={retryHref} className="hover:bg-muted inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium">
          {t("reload")}
        </a>
      </div>
    </SectionCard>
  );
}
