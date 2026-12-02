export const DEMO_RIBBON_TEXT = "Akun demo Marky. Pesanan di sini tidak diproses sungguhan.";

/** Pita penanda akun demo. Warna hanya dari token tema (lihat themeToCssVars). */
export function DemoRibbon({ isDemo }: { isDemo: boolean }) {
  if (!isDemo) return null;
  return (
    <p
      role="note"
      className="sticky top-0 z-30 px-4 py-2 text-center text-xs font-medium"
      style={{ backgroundColor: "var(--primary)", color: "var(--primary-foreground)" }}
    >
      {DEMO_RIBBON_TEXT}
    </p>
  );
}
