"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { localeCookie } from "@/i18n/cookie";
import { LOCALE_LABEL, VISITOR_LOCALES, type VisitorLocale } from "@/i18n/locales";
import { cn } from "@/lib/utils";

function remember(locale: VisitorLocale) {
  document.cookie = localeCookie(locale, window.location.protocol === "https:");
}

/**
 * Pengganti bahasa halaman pengunjung. Warna mengikuti currentColor, jadi aman di landing maupun
 * halaman bertema merchant. Pilihan disimpan di cookie host ini lalu halaman dirender ulang; bila
 * `enHref`/`idHref` diberikan (landing `/` dan `/en`), pindah ke alamat itu dengan muat penuh.
 */
export function LanguageSwitcher({
  current,
  enHref,
  idHref,
  className,
}: {
  current: VisitorLocale;
  enHref?: string;
  idHref?: string;
  className?: string;
}) {
  const t = useTranslations("visitorCommon.languageSwitcher");
  const router = useRouter();
  const hrefs: Record<VisitorLocale, string | undefined> = { id: idHref, en: enHref };

  return (
    <div role="group" aria-label={t("label")} className={cn("inline-flex items-center gap-1 text-sm", className)}>
      {VISITOR_LOCALES.map((locale) => {
        const itemClass = "rounded-md px-2 py-1 underline-offset-4";
        if (locale === current) {
          return (
            <span key={locale} lang={locale} aria-current="true" className={cn(itemClass, "font-semibold underline")}>
              {LOCALE_LABEL[locale]}
            </span>
          );
        }
        const href = hrefs[locale];
        const idleClass = cn(itemClass, "opacity-70 hover:underline hover:opacity-100 focus-visible:opacity-100");
        // <a> biasa, bukan next/link: root layout (penyedia katalog klien) hanya dirender ulang saat muat penuh.
        return href ? (
          <a key={locale} href={href} lang={locale} hrefLang={locale} onClick={(e) => {
              // Buka di tab baru (ctrl/cmd/shift/tengah) tidak mengganti bahasa tab ini.
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              remember(locale);
            }}
            className={idleClass}
          >
            {LOCALE_LABEL[locale]}
          </a>
        ) : (
          <button
            key={locale}
            type="button"
            lang={locale}
            onClick={() => {
              remember(locale);
              router.refresh();
            }}
            className={cn(idleClass, "cursor-pointer")}
          >
            {LOCALE_LABEL[locale]}
          </button>
        );
      })}
    </div>
  );
}
