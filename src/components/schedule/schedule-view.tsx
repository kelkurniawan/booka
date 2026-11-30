import Link from "next/link";

import { PAYMENT_GROUP_STYLE } from "@/components/booking/payment-badge";
import type { ScheduleGrid } from "@/app/dashboard/lapangan/schedule-grid";
import type { PaymentGroup } from "@/lib/booking/payment-state";
import { cn } from "@/lib/utils";

/** Legenda J1: kotak 16px bergaya blok, nama kelompok tebal, lalu keterangan. */
const LEGEND: { group: PaymentGroup; name: string; rest: string }[] = [
  { group: "LUNAS", name: "Lunas", rest: "" },
  { group: "DP", name: "DP dibayar", rest: ", sisa di tempat" },
  { group: "BELUM_BAYAR", name: "Belum bayar", rest: ", di tempat atau menunggu QRIS" },
  { group: "PERMINTAAN", name: "Permintaan", rest: ", belum dikonfirmasi" },
];

export function ScheduleLegend({ tour }: { tour?: string }) {
  return (
    <ul aria-label="Arti tanda" data-tour={tour} className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
      {LEGEND.map((i) => (
        <li key={i.group} className="flex items-center gap-2">
          <span aria-hidden="true" className={cn("size-4 shrink-0 rounded", PAYMENT_GROUP_STYLE[i.group])} />
          <span>
            <strong className="font-semibold">{i.name}</strong>
            {i.rest}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Kisi jadwal (L3/L4 lapangan, J1 Jadwal). Murni server component: blok dan sel
 * kosong adalah tautan, jadi tidak butuh state klien. Tinggi per jam lewat
 * variabel CSS --hr (72px di HP, 44px mulai md).
 */
export function ScheduleView({
  grid,
  rowMinutes,
  hrefBase,
  addHref,
  selectedId,
  tour,
}: {
  grid: ScheduleGrid;
  rowMinutes: 30 | 60;
  /** URL halaman ini tanpa `b`, sudah berisi query (mis. `?date=...`); blok menambah `&b=`. */
  hrefBase: string;
  /** Tautan sel kosong ke booking manual untuk kolom dan jam itu. */
  addHref: (columnId: string, time: string) => string;
  selectedId: string | null;
  tour?: string;
}) {
  const rowH = `calc(var(--hr) * ${rowMinutes / 60})`;
  const cols = grid.columns.length;
  return (
    <div
      data-tour={tour}
      className="max-h-[70vh] min-w-0 overflow-auto rounded-xl border [--hr:72px] md:[--hr:44px]"
    >
      <div
        className="grid"
        style={{ gridTemplateColumns: `56px repeat(${cols}, minmax(132px, 1fr))`, minWidth: `${56 + cols * 132}px` }}
      >
        <div className="bg-background sticky left-0 z-20 border-r">
          <div className="bg-background sticky top-0 z-30 h-12 border-b" />
          {grid.hours.map((h, i) => (
            <div
              key={h.time}
              style={{ height: rowH }}
              className={cn("flex flex-col border-b px-2 py-1 text-xs tabular-nums", h.peak && "bg-muted/50")}
            >
              <span>{h.label}</span>
              {h.peak && !grid.hours[i - 1]?.peak ? <span className="text-muted-foreground text-[11px]">Jam ramai</span> : null}
            </div>
          ))}
        </div>
        {grid.columns.map(({ column, blocks }) => (
          <div key={column.id} className="relative border-r">
            <div className="bg-background sticky top-0 z-10 flex h-12 flex-col justify-center border-b px-2.5">
              <span className="truncate font-semibold">{column.name}</span>
              <span className="text-muted-foreground truncate text-xs">{column.note}</span>
            </div>
            {grid.hours.map((h) => (
              <Link
                key={h.time}
                href={addHref(column.id, h.time)}
                aria-label={`Tambah booking ${column.name} jam ${h.label}`}
                style={{ height: rowH }}
                className="hover:bg-muted/40 focus-visible:ring-ring/50 block border-b outline-none focus-visible:ring-2"
              />
            ))}
            {blocks.map((b) => (
              <Link
                key={b.bookingId}
                href={`${hrefBase}&b=${b.bookingId}`}
                scroll={false}
                aria-label={b.aria}
                aria-current={selectedId === b.bookingId ? "true" : undefined}
                style={{
                  top: `calc(48px + var(--hr) * ${(b.rowStart * rowMinutes) / 60} + 2px)`,
                  height: `calc(var(--hr) * ${(b.rowSpan * rowMinutes) / 60} - 4px)`,
                }}
                className={cn(
                  "focus-visible:ring-ring absolute right-1 left-1 z-[5] flex flex-col gap-0.5 overflow-hidden *:shrink-0 rounded-lg p-1.5 text-left text-[13px] outline-none focus-visible:ring-2",
                  PAYMENT_GROUP_STYLE[b.group],
                  selectedId === b.bookingId && "ring-muted-foreground ring-[3px]",
                )}
              >
                <span className="bg-background text-foreground border-foreground w-fit rounded border px-1 font-mono text-[11px]">
                  {b.code}
                </span>
                <span className="truncate font-semibold">{b.label}</span>
                <span className="truncate text-xs">{b.service}</span>
                <span className="text-xs">{b.time}</span>
                <span className="truncate text-xs">{b.payLabel}</span>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
