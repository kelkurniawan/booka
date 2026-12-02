import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";

import { MarkyLogo } from "@/components/brand/marky-mark";
import { LanguageSwitcher } from "@/components/language-switcher";
import { englishPath, landingHome } from "@/lib/marketing/landing-text";
import { ROUTES } from "@/lib/routes";

import { MastheadMenu } from "./masthead-menu";

/**
 * Masthead: pengganti bahasa di atas, lalu tautan kiri, wordmark tengah, Masuk dan CTA kanan.
 * `idPath` adalah alamat Indonesia halaman ini (`/` atau `/untuk/<slug>`). Masuk memakai <a> biasa:
 * halaman tanpa awalan bisa berbahasa lain dari `/en`, dan katalog klien hanya berganti saat muat penuh.
 */
export function Masthead({ idPath }: { idPath: string }) {
  const t = useTranslations("landing.nav");
  const locale = useLocale();
  const home = landingHome(locale);
  return (
    <header className="wrap" style={{ paddingTop: "var(--space-lg)", position: "relative" }}>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "var(--space-sm)" }}>
        <LanguageSwitcher current={locale === "en" ? "en" : "id"} idHref={idPath} enHref={englishPath(idPath)} />
      </div>
      <div
        className="masthead"
        style={{
          alignItems: "center",
          gap: "var(--space-md)",
          paddingBottom: "var(--space-md)",
          borderBottom: "1px solid var(--color-rule)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          <MastheadMenu />
          <nav aria-label={t("main")} className="masthead-links" style={{ fontSize: "var(--text-small)" }}>
            <Link href={`${home}#alur`} style={{ textDecoration: "none" }}>{t("howItWorks")}</Link>
            <Link href={`${home}#harga`} style={{ textDecoration: "none" }}>{t("pricing")}</Link>
            <Link href={`${home}#tanya`} style={{ textDecoration: "none" }}>{t("faq")}</Link>
          </nav>
        </div>
        <Link
          href={home}
          aria-label={t("home")}
          style={{
            justifySelf: "center",
            textDecoration: "none",
            fontSize: "clamp(30px, 3.4vw, 44px)",
            fontWeight: 700,
            letterSpacing: "-0.05em",
            lineHeight: 1,
          }}
        >
          <MarkyLogo />
        </Link>
        <div style={{ justifySelf: "end", display: "flex", alignItems: "center", gap: "var(--space-md)" }}>
          <a href={ROUTES.login} className="masthead-login" style={{ fontSize: "var(--text-small)", textDecoration: "none" }}>
            {t("login")}
          </a>
          <a
            href="#klaim"
            className="btn btn--ink"
            style={{ minHeight: 44, padding: "0 var(--space-md)", fontSize: "var(--text-small)" }}
          >
            <span className="cta-long">{t("startLong")}</span>
            <span className="cta-short">{t("startShort")}</span>
          </a>
        </div>
      </div>
    </header>
  );
}
