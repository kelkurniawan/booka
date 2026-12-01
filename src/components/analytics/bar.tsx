import { cn } from "@/lib/utils";
import type { Color } from "@/lib/analytics/view";

// Kelas literal supaya Tailwind menemukannya; warna hanya lewat token --chart-*.
export const BG: Record<Color | 0, string> = {
  // 0 = abu netral untuk baris tanpa seri (layanan kelima, Lainnya).
  0: "bg-muted-foreground/50",
  1: "bg-chart-1",
  2: "bg-chart-2",
  3: "bg-chart-3",
  4: "bg-chart-4",
  5: "bg-chart-5",
  6: "bg-chart-6",
};

export const FG: Record<Color, string> = {
  1: "text-chart-1",
  2: "text-chart-2",
  3: "text-chart-3",
  4: "text-chart-4",
  5: "text-chart-5",
  6: "text-chart-6",
};

/** Batang mendatar dekoratif; angkanya selalu ditulis di sebelahnya. */
export function Bar({ width, color, className }: { width: number; color: Color | 0; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("bg-muted block h-2.5 min-w-0 overflow-hidden rounded-[4px]", className)}>
      <span className={cn("block h-full rounded-[4px]", BG[color])} style={{ width: `${Math.max(0, Math.min(100, width))}%` }} />
    </span>
  );
}

export function Swatch({ color, className }: { color: Color; className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", BG[color], className)} />;
}

/** Cincin fokus keyboard yang tetap terlihat di atas sel jeruk dan plum. */
export const FOCUS = "focus-visible:ring-foreground focus-visible:ring-offset-background focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none";
