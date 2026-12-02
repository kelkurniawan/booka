import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { isDemoSector } from "@/lib/demo/sectors";

import { leaveDemoAccount } from "./leave-action";

/** Bilah penanda akun demo di atas dashboard, dengan jalan kembali ke akun utama. */
export function DemoBar({ sector }: { sector: string | null }) {
  const t = useTranslations("demo.bar");
  const ts = useTranslations("demo.sectors");
  const label = isDemoSector(sector) ? ts(sector) : "";
  return (
    <div
      data-print="hidden"
      role="note"
      className="bg-primary text-primary-foreground flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
    >
      <span className="font-medium">{t("mode", { label })}</span>
      <form action={leaveDemoAccount}>
        <Button type="submit" size="sm" variant="secondary">
          {t("leave")}
        </Button>
      </form>
    </div>
  );
}
