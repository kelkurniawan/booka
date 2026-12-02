"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { landingHome } from "@/lib/marketing/landing-text";
import { ROUTES } from "@/lib/routes";

const linkStyle = {
  display: "flex",
  alignItems: "center",
  minHeight: 48,
  textDecoration: "none",
  fontSize: 17,
} as const;

/** Menu HP: tombol 44px plus panel. Panel diposisikan absolut di bawah masthead. */
export function MastheadMenu() {
  const t = useTranslations("landing.nav");
  const home = landingHome(useLocale());
  const [open, setOpen] = useState(false);
  const links = [
    { href: `${home}#alur`, label: t("howItWorks") },
    { href: `${home}#harga`, label: t("pricing") },
    { href: `${home}#tanya`, label: t("faq") },
    { href: ROUTES.login, label: t("login") },
  ];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="menu-btn"
        aria-expanded={open}
        aria-controls="menu-hp"
        aria-label={t("menu")}
        onClick={() => setOpen((v) => !v)}
        style={{
          width: 44,
          height: 44,
          marginLeft: -10,
          alignItems: "center",
          justifyContent: "center",
          border: 0,
          borderRadius: "var(--radius-card)",
          background: "transparent",
          color: "var(--color-ink)",
          cursor: "pointer",
        }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      <nav
        id="menu-hp"
        className="menu-panel"
        data-open={open}
        aria-label={t("mobile")}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: "100%",
          zIndex: 10,
          flexDirection: "column",
          padding: "var(--space-sm) clamp(20px, 4vw, 48px)",
          background: "var(--color-paper)",
          borderBottom: "1px solid var(--color-rule)",
        }}
      >
        {links.map((l) => (
          <a key={l.href} href={l.href} onClick={() => setOpen(false)} style={linkStyle}>
            {l.label}
          </a>
        ))}
      </nav>
    </>
  );
}
