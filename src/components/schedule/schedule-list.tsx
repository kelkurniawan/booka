"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";

import { PAYMENT_GROUP_STYLE } from "@/components/booking/payment-badge";
import { scheduleListItems, type ScheduleGrid } from "@/app/dashboard/lapangan/schedule-grid";
import { cn } from "@/lib/utils";

/**
 * Jadwal di HP (papan J2): daftar urut jam, satu kartu per booking dengan
 * bentuk status bayar yang sama dengan kisi. Chip di atas menyaring satu kolom.
 */
export function ScheduleList({
  grid,
  hrefBase,
  selectedId,
  tour,
}: {
  grid: ScheduleGrid;
  /** Sama dengan ScheduleView: URL tanpa `b`, kartu menambah `&b=`. */
  hrefBase: string;
  selectedId: string | null;
  tour?: string;
}) {
  // State bertahan lintas navigasi lunak; id yang tak ada di rentang baru jatuh ke Semua.
  const t = useTranslations("schedule");
  const [picked, setColumnId] = useState<string | null>(null);
  const { activeId: columnId, items } = scheduleListItems(grid, picked);
  const chips = [{ id: null, name: t("all") }, ...grid.columns.map(({ column }) => column)];
  const chosen = chips.find((c) => c.id === columnId)?.name ?? t("all");

  return (
    <div data-tour={tour} className="flex flex-col gap-3">
      <div role="group" aria-label={t("pickColumn")} className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {chips.map((c) => (
          <button
            key={c.id ?? "semua"}
            type="button"
            aria-pressed={columnId === c.id}
            onClick={() => setColumnId(c.id)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium",
              columnId === c.id ? "bg-foreground text-background border-foreground" : "bg-background",
            )}
          >
            {c.name}
          </button>
        ))}
      </div>
      {items.length === 0 ? (
        <p className="text-muted-foreground rounded-xl border border-dashed p-6 text-center text-sm">
          {t("noneFor", { name: chosen })}
        </p>
      ) : (
        <ol className="flex flex-col gap-2">
          {items.map((b) => (
            <li key={b.bookingId} className="flex items-start gap-3">
              <span className="w-12 shrink-0 pt-2.5 text-sm font-semibold tabular-nums">{b.start}</span>
              <Link
                href={`${hrefBase}&b=${b.bookingId}`}
                scroll={false}
                aria-label={b.aria}
                aria-current={selectedId === b.bookingId ? "true" : undefined}
                className={cn(
                  "focus-visible:ring-ring flex min-h-11 min-w-0 flex-1 flex-col gap-1 rounded-xl px-3 py-2.5 outline-none focus-visible:ring-2",
                  PAYMENT_GROUP_STYLE[b.group],
                  selectedId === b.bookingId && "ring-muted-foreground ring-[3px]",
                )}
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="bg-background text-foreground border-foreground rounded border px-1.5 font-mono text-xs font-semibold">
                    {b.code}
                  </span>
                  <span className="text-xs font-medium">{b.payLabel}</span>
                </span>
                <span className="truncate font-semibold">{b.label}</span>
                <span className="truncate text-xs">
                  {b.service}, {b.columnName}, {b.time}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
