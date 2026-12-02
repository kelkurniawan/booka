import { useTranslations } from "next-intl";

import { comparisonRows } from "@/lib/marketing/landing-text";
import { EARLY_ACCESS_FREE, PLANS, type Plan } from "@/lib/plans";
import { earlyAccessText, planText } from "@/lib/plans-text";

import { RadioSwitch, SwitchPanel } from "./radio-switch";

const muted = { color: "var(--color-board-muted)" } as const;

/** Nama, harga, dan untuk siapa paket memakai katalog `billing` (sama dengan /dashboard/billing). */
export function Pricing() {
  const t = useTranslations("landing.pricing");
  const billing = useTranslations("billing");
  const early = earlyAccessText(billing);
  const rows = comparisonRows(useTranslations("landing"));
  const plans = PLANS.map((p) => ({ ...p, ...planText(billing, p) }));
  const ctaFor = (p: Plan) =>
    EARLY_ACCESS_FREE ? t("ctaFree") : p.tier === "STARTER" ? t("ctaStarter") : t("ctaFromStarter");
  const priceHead = (p: Plan & { price: string }) => (p.monthlyPriceIdr > 0 ? t("perMonth", { price: p.price }) : p.price);
  return (
    <section id="harga" aria-labelledby="harga-h" style={{ background: "var(--color-board)", color: "var(--color-board-type)" }}>
      <div className="wrap" style={{ paddingTop: "var(--space-4xl)", paddingBottom: "var(--space-4xl)", display: "flex", flexDirection: "column", gap: "var(--space-2xl)" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: "var(--space-xl)" }}>
          <h2 id="harga-h" style={{ fontSize: "var(--text-section)", lineHeight: 1.04, maxWidth: "14ch" }}>{EARLY_ACCESS_FREE ? early.note : t("titlePaid")}</h2>
          <p style={{ margin: 0, display: "flex", alignItems: "baseline", gap: "var(--space-sm)" }}>
            <span style={{ fontSize: "clamp(72px, 11vw, 168px)", fontWeight: 600, letterSpacing: "-0.05em", lineHeight: 0.85 }}>Rp0</span>{/* i18n-ignore */}
            <span style={{ fontSize: "var(--text-title)", fontWeight: 500, ...muted }}>{EARLY_ACCESS_FREE ? t("zeroEarly") : t("zeroPaid")}</span>
          </p>
        </div>

        {EARLY_ACCESS_FREE ? (
          <p style={{ margin: 0, fontSize: "var(--text-body)" }}>
            <strong>{t("futureHeading")}.</strong> <span style={muted}>{early.detail}</span>
          </p>
        ) : null}

        <div className="price-mobile" data-switch style={{ flexDirection: "column", gap: "var(--space-lg)" }}>
          <RadioSwitch name="paket" legend={t("choosePlan")} options={plans.map((p) => p.name)} defaultIndex={1} tone="board" />
          {plans.map((p, i) => (
            <SwitchPanel key={p.tier} index={i}>
              <article aria-labelledby={`plan-h-${p.tier}`} style={{ display: "flex", flexDirection: "column", gap: "var(--space-md)", padding: "var(--space-lg)", borderRadius: 12, border: "1px solid var(--color-board-rule)" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <h3 id={`plan-h-${p.tier}`} style={{ fontSize: "var(--text-title)" }}>{p.name}</h3>
                  <span style={muted}>{p.audience}</span>
                </div>
                <p style={{ margin: 0, display: "flex", alignItems: "baseline", gap: "var(--space-sm)", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 44, fontWeight: 600, letterSpacing: "-0.04em", lineHeight: 1 }}>{p.price}</span>
                  <span style={muted}>{p.period}</span>
                </p>
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" }}>
                  {rows.map((r) => {
                    const v = r.values[p.tier];
                    return (
                      <li key={r.label} style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "12px 0", borderTop: "1px solid var(--color-board-rule)", ...(v ? {} : muted) }}>
                        <span>{r.label}</span>
                        <span style={{ fontWeight: 600, textAlign: "right" }}>{v ?? t("notIncluded")}</span>
                      </li>
                    );
                  })}
                </ul>
                <a href="#klaim" className="btn btn--card" style={{ width: "100%", boxSizing: "border-box" }}>{ctaFor(p)}</a>
              </article>
            </SwitchPanel>
          ))}
          {/* Klaim dicocokkan: perubahan paket ditangani manual tim Marky (dashboard/billing/page.tsx). */}
          <span style={{ fontSize: "var(--text-small)", ...muted }}>{EARLY_ACCESS_FREE ? t("footEarly") : t("footPaid")}</span>
        </div>

        <div className="price-table" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 640, borderCollapse: "collapse", fontSize: 16 }}>
            <caption className="sr-only">{t("caption")}</caption>
            <thead>
              <tr style={{ textAlign: "left" }}>
                <th scope="col" style={{ padding: "0 0 var(--space-md)", width: "34%", fontWeight: 500, ...muted }}>{t("planColumn")}</th>
                {plans.map((p, i) => (
                  <th key={p.tier} scope="col" style={{ padding: i < 2 ? "0 var(--space-md) var(--space-md) 0" : "0 0 var(--space-md)", verticalAlign: "bottom" }}>
                    <span style={{ display: "block", fontSize: "var(--text-title)", fontWeight: 600 }}>{p.name}</span>
                    <span className="fig" style={{ fontWeight: 400, ...muted }}>{priceHead(p)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} style={{ borderTop: "1px solid var(--color-board-rule)" }}>
                  <th scope="row" style={{ padding: "14px var(--space-md) 14px 0", textAlign: "left", fontWeight: 400, ...muted }}>{r.label}</th>
                  {PLANS.map((p, i) => (
                    <td key={p.tier} style={{ padding: i < 2 ? "14px var(--space-md) 14px 0" : "14px 0" }}>{r.values[p.tier] ?? t("no")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="price-foot" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--space-md)" }}>
          <a href="#klaim" className="btn btn--card">{EARLY_ACCESS_FREE ? t("ctaFree") : t("ctaStarter")}</a>
          <span style={{ fontSize: "var(--text-small)", ...muted }}>{t("noCard")}</span>
        </div>
      </div>
    </section>
  );
}
