import { useTranslations } from "next-intl";

/** Teks pita dari katalog; komponen terpisah supaya DemoRibbon bisa keluar lebih awal tanpa melanggar aturan hook. */
export function DemoRibbonText() {
  const t = useTranslations("booking");
  return t("demoRibbon");
}

/** Pita penanda akun demo. Warna hanya dari token tema (lihat themeToCssVars). */
export function DemoRibbon({ isDemo }: { isDemo: boolean }) {
  if (!isDemo) return null;
  return (
    <p
      role="note"
      className="sticky top-0 z-30 px-4 py-2 text-center text-xs font-medium"
      style={{ backgroundColor: "var(--primary)", color: "var(--primary-foreground)" }}
    >
      <DemoRibbonText />
    </p>
  );
}
