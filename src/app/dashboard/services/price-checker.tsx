"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { courtPrice, durationOptions, type CourtPriceRule } from "@/lib/booking/court";
import { formatRupiah } from "@/lib/format";

import { hoursLabel } from "./duration";
import { dotted } from "./peak-pricing-editor";

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
// Senin 2026-11-16; hari ke-d jatuh pada tanggal 15 + d. courtPrice hanya butuh hari dalam pekan.
const dateFor = (d: number) => `2026-11-${15 + d}`;

/** "Cek harga": memakai courtPrice TS yang sama dengan halaman publik. */
export function PriceChecker({
  basePerHour,
  rules,
  unit,
  minMinutes,
  maxMinutes,
}: {
  basePerHour: number;
  rules: CourtPriceRule[];
  unit: 30 | 60;
  minMinutes: number;
  maxMinutes: number;
}) {
  const t = useTranslations("services");
  const [day, setDay] = useState(6);
  const [start, setStart] = useState("16:30");
  const [len, setLen] = useState(90);

  const starts: string[] = [];
  for (let m = 6 * 60; m < 24 * 60; m += unit) {
    starts.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }
  const lens = durationOptions({ minMinutes, maxMinutes, unitMinutes: unit });
  // Pilihan yang tidak lagi ada setelah unit atau batas berubah diganti yang terdekat.
  const startNow = starts.includes(start) ? start : starts[0];
  const lenNow = lens.includes(len) ? len : (lens[0] ?? minMinutes);

  const { total, segments } = courtPrice({
    basePerHour,
    rules,
    dateISO: dateFor(day),
    startHHMM: startNow,
    durationMinutes: lenNow,
    unitMinutes: unit,
  });
  const sel = "h-9 w-full rounded-lg border bg-background px-2.5 text-sm";

  return (
    <aside aria-labelledby="cek-h" className="flex flex-col gap-3 rounded-xl border p-4">
      <h3 id="cek-h" className="text-sm font-semibold">{t("checker.title")}</h3>
      <p className="text-muted-foreground text-[13px]">{t("checker.intro")}</p>
      <div className="flex flex-wrap gap-2">
        <label className="flex flex-1 basis-24 flex-col gap-1">
          <span className="text-muted-foreground text-xs">{t("checker.day")}</span>
          <select className={sel} value={day} onChange={(e) => setDay(Number(e.target.value))}>
            {DAY_KEYS.map((key, i) => <option key={key} value={i + 1}>{t(`days.${key}`)}</option>)}
          </select>
        </label>
        <label className="flex flex-1 basis-24 flex-col gap-1">
          <span className="text-muted-foreground text-xs">{t("checker.start")}</span>
          <select className={sel} value={startNow} onChange={(e) => setStart(e.target.value)}>
            {starts.map((s) => <option key={s} value={s}>{dotted(s)}</option>)}
          </select>
        </label>
        <label className="flex flex-1 basis-24 flex-col gap-1">
          <span className="text-muted-foreground text-xs">{t("checker.length")}</span>
          <select className={sel} value={lenNow} onChange={(e) => setLen(Number(e.target.value))}>
            {lens.map((m) => <option key={m} value={m}>{hoursLabel(t, m)}</option>)}
          </select>
        </label>
      </div>
      <dl className="flex flex-col gap-1.5 border-t pt-2.5 text-sm">
        {segments.map((s) => (
          <div key={s.fromHHMM} className="flex justify-between gap-2">
            <dt className="text-muted-foreground">
              {t(s.peak ? "checker.segmentPeak" : "checker.segmentNormal", { from: dotted(s.fromHHMM), to: dotted(s.toHHMM) })}
            </dt>
            <dd>{formatRupiah(Math.round((s.pricePerHour * s.minutes) / 60))}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-2 border-t pt-1.5 font-semibold">
          <dt>{t("checker.total")}</dt>
          <dd>{formatRupiah(total)}</dd>
        </div>
      </dl>
    </aside>
  );
}
