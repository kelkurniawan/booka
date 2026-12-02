import { useTranslations } from "next-intl";

import { policies } from "@/lib/marketing/landing-text";
import { ROUTES } from "@/lib/routes";

/** Tautan ke dokumen hukum memakai <a> biasa: halaman tanpa awalan bisa berbahasa lain dari `/en`. */
export function Policies() {
  const landing = useTranslations("landing");
  const t = useTranslations("landing.policies");
  return (
    <section id="kebijakan" aria-labelledby="kebijakan-h" className="wrap" style={{ paddingTop: "var(--space-xl)", paddingBottom: "var(--space-3xl)", display: "flex", flexDirection: "column", gap: "var(--space-xl)" }}>
      <h2 id="kebijakan-h" style={{ fontSize: "var(--text-section)", lineHeight: 1.04, maxWidth: "16ch" }}>{t("heading")}</h2>
      {/* Baris bergaris, bukan kartu kembar: urutannya sama penting, jadi tidak diberi bobot visual berbeda. */}
      <ul className="ruled-list">
        {policies(landing).map((p) => (
          <li key={p.title}>
            <h3>{p.title}</h3>
            <p>{p.body}</p>
          </li>
        ))}
      </ul>
      <p style={{ margin: 0, display: "flex", flexWrap: "wrap", gap: "var(--space-sm) var(--space-lg)" }}>
        <a href={ROUTES.terms}>{t("terms")}</a>
        <a href={ROUTES.privacy}>{t("privacy")}</a>
      </p>
    </section>
  );
}
