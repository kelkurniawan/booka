import type { PaymentGroup } from "@/lib/booking/payment-state";
import { cn } from "@/lib/utils";

/** Satu gaya per kelompok, dipakai lencana, blok jadwal, dan legenda. Bentuk membedakan, bukan warna. */
export const PAYMENT_GROUP_STYLE: Record<PaymentGroup, string> = {
  LUNAS: "bg-foreground text-background border border-foreground",
  DP: "bg-muted text-foreground border border-foreground",
  BELUM_BAYAR: "bg-background text-foreground border-2 border-foreground",
  PERMINTAAN: "bg-background text-muted-foreground border-2 border-dashed border-muted-foreground",
};

/** Lencana status bayar: Lunas hitam penuh, DP setengah terisi, Belum bayar garis tebal, Permintaan putus-putus. */
export function PaymentBadge({ group, label, className }: { group: PaymentGroup; label: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex min-h-6 items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap",
        PAYMENT_GROUP_STYLE[group],
        className,
      )}
    >
      {group === "DP" ? (
        <span
          aria-hidden="true"
          className="border-foreground size-3 rounded-full border"
          style={{ background: "linear-gradient(90deg, var(--foreground) 50%, transparent 50%)" }}
        />
      ) : null}
      {label}
    </span>
  );
}
