import { contrastRatio, relativeLuminance } from "./color";
import type { ResolvedTheme } from "./types";

export type ButtonContrast = {
  adjusted: boolean;
  /** Kunci katalog `validation.contrast.<kind>`. */
  kind: "ok" | "darker" | "lighter";
  /** Rasio kontras mentah; dibulatkan satu desimal oleh templat ICU. */
  ratio: number;
};

/** Keadaan kontras teks tombol: apakah teks disesuaikan agar tetap terbaca, dan ke arah mana. */
export function buttonContrast(theme: ResolvedTheme): ButtonContrast {
  const ratio = contrastRatio(theme.buttonText, theme.buttonFill);
  const adjusted = theme.buttonStyle !== "FILLED" && theme.buttonText !== theme.accentFill;
  if (!adjusted) return { adjusted, kind: "ok", ratio };
  const darker = relativeLuminance(theme.buttonText) < relativeLuminance(theme.accentFill);
  return { adjusted, kind: darker ? "darker" : "lighter", ratio };
}

/** Pesan netral berbahasa Indonesia (tes dan Storybook); editor memakai katalog `validation.contrast`. */
export function buttonContrastMessage(theme: ResolvedTheme): {
  adjusted: boolean;
  message: string;
} {
  const { adjusted, kind, ratio } = buttonContrast(theme);
  const rasio = ratio.toFixed(1).replace(".", ",");
  if (kind === "ok") {
    return { adjusted, message: `Teks tombol terbaca jelas (kontras ${rasio}:1). Lolos standar WCAG AA.` };
  }
  const arah = kind === "darker" ? "gelap" : "terang";
  return {
    adjusted,
    message: `Warna aksen kurang kontras untuk teks tombol. Marky otomatis memakai warna teks yang lebih ${arah} (kontras ${rasio}:1).`,
  };
}
