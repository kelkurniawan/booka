import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";

import type { VisitorLocale } from "@/i18n/locales";
import { markDataUri } from "@/lib/brand/mark";
import { OG_IMAGE_SIZE } from "@/lib/site";

import { industryBySlug } from "./industries";
import { industryText } from "./landing-text";

// Satori tidak membaca oklch, jadi hex dari token Coral (Keputusan 19).
const PAPER = "#f7f3ef";
const INK = "#1d1814";
const MUTED = "#625a54";
const STAMP = "#b8492f";

/** Kartu OG bersama untuk beranda dan halaman per jenis usaha. */
export async function renderOgCard({ title, subtitle, stamp }: { title: string; subtitle: string; stamp: string }) {
  const font = await readFile(
    join(process.cwd(), "src/assets/fonts/general-sans/GeneralSans-Semibold.otf"),
  );
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 80,
          background: PAPER,
          color: INK,
          fontFamily: "General Sans",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Satori hanya mengenal <img> */}
            <img src={markDataUri({ color: INK })} width={46} height={46} alt="" />
            <div style={{ fontSize: 44, letterSpacing: -2 }}>marky</div>
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 28,
              color: STAMP,
              border: `3px solid ${STAMP}`,
              borderRadius: 8,
              padding: "4px 18px",
              transform: "rotate(-4deg)",
            }}
          >
            {stamp}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: 76, lineHeight: 1.05, letterSpacing: -2 }}>{title}</div>
          <div style={{ fontSize: 34, color: MUTED }}>{subtitle}</div>
        </div>
      </div>
    ),
    { ...OG_IMAGE_SIZE, fonts: [{ name: "General Sans", data: font, style: "normal", weight: 600 }] },
  );
}

// Gambar OG dibuat saat build (tanpa request), jadi bahasanya selalu eksplisit.

/** Kartu OG beranda `/` atau `/en`. */
export async function landingOgCard(locale: VisitorLocale) {
  const t = await getTranslations({ locale, namespace: "landing.hero" });
  return renderOgCard({ title: t("title"), subtitle: t("lead"), stamp: t("paid") });
}

/** Kartu OG /untuk/<slug> atau /en/untuk/<slug>; null bila slug tidak dikenal. */
export async function industryOgCard(locale: VisitorLocale, slug: string) {
  const industry = industryBySlug(slug);
  if (!industry) return null;
  const [landing, industries] = await Promise.all([
    getTranslations({ locale, namespace: "landing" }),
    getTranslations({ locale, namespace: "industries" }),
  ]);
  const text = industryText(landing, industries, industry);
  return renderOgCard({ title: text.h1, subtitle: text.name, stamp: landing("hero.paid") });
}
