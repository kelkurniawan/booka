import { MARK_PATH, MARK_STROKE, MARK_TRANSFORM } from "@/lib/brand/mark";
import { cn } from "@/lib/utils";

import { loaderLabel } from "./loader-label";

/**
 * Simbol Marky "Lingkar", satu warna (currentColor). Bentuknya dari
 * src/lib/brand/mark.ts, sumber yang sama dengan favicon dan gambar OG.
 * Tanpa `title` simbol dianggap hiasan; dengan `title` jadi gambar berlabel.
 */
export function MarkyMark({ className, title }: { className?: string; title?: string }) {
  const a11y = title
    ? ({ role: "img", "aria-label": title } as const)
    : ({ "aria-hidden": true } as const);
  return (
    <svg viewBox="0 0 100 100" className={cn("shrink-0", className)} {...a11y}>
      <path
        d={MARK_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth={MARK_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        transform={MARK_TRANSFORM}
      />
    </svg>
  );
}

/**
 * Simbol + tulisan "marky". Ukurannya mengikuti font-size induk: simbol
 * 1,05 kali tinggi huruf, jarak 0,3 em (spek logo). Font: General Sans dari
 * layout pemasaran (display optional, tanpa geser) bila ada, selain itu
 * --font-wordmark dari layout akar. var() tanpa cadangan membuat seluruh
 * font-family gugur, jadi cadangannya wajib ada.
 */
export function MarkyLogo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-[0.3em] leading-none", className)}>
      <MarkyMark className="size-[1.05em]" />
      <span className="font-[family-name:var(--font-general-sans,var(--font-wordmark)),ui-sans-serif,system-ui,sans-serif] font-bold tracking-[-0.05em]">
        marky
      </span>
    </span>
  );
}

/**
 * Loading layar penuh: simbol ditekan lalu lepas (kelas marky-press di
 * globals.css, berhenti saat prefers-reduced-motion). Untuk isi halaman tetap
 * pakai skeleton.
 */
export function MarkyLoader({ label }: { label?: string }) {
  const { text, visible } = loaderLabel(label);
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-4">
      <MarkyMark className="marky-press size-14" />
      <span className={visible ? "text-muted-foreground text-sm" : "sr-only"}>{text}</span>
    </div>
  );
}
