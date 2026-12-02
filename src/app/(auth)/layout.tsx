import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";

import { MarkyLogo } from "@/components/brand/marky-mark";
import { LanguageSwitcher } from "@/components/language-switcher";
import { isVisitorLocale } from "@/i18n/locales";
import { ROUTES } from "@/lib/routes";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations("auth.layout");
  const locale = await getLocale();

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-8 px-4 py-10">
      <Link href={ROUTES.home} aria-label={t("homeAria")} className="inline-flex min-h-11 items-center text-2xl">
        <MarkyLogo />
      </Link>
      <main className="w-full max-w-sm">{children}</main>
      <LanguageSwitcher current={isVisitorLocale(locale) ? locale : "id"} className="text-muted-foreground" />
      <p className="text-muted-foreground max-w-sm text-center text-xs">
        {t.rich("terms", {
          terms: (chunks) => (
            <Link href={ROUTES.terms} className="hover:text-foreground underline">
              {chunks}
            </Link>
          ),
          privacy: (chunks) => (
            <Link href={ROUTES.privacy} className="hover:text-foreground underline">
              {chunks}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}
