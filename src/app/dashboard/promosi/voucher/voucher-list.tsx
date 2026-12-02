"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { MONTHS_ID_SHORT, formatRupiah, toJakartaWallClock } from "@/lib/format";
import type { VoucherStatus } from "@/lib/booking/voucher";
import { LOCALE_TAG, type Locale } from "@/i18n/locales";
import { cn } from "@/lib/utils";
import type { Voucher } from "@/types/database";

import { VoucherForm, type ServiceOption } from "./voucher-form";

export type VoucherRow = { voucher: Voucher; used: number; status: VoucherStatus };

/** "Tanpa batas" | "1 sampai 31 Des" | "Mulai 1 Des" | "Sampai 31 Des". Akhir bersifat eksklusif di DB. */
export function validityLabel(
  startsAt: string | null,
  endsAt: string | null,
  t: ReturnType<typeof useTranslations<"promo.validity">>,
  locale: string,
): string {
  const fmt = (iso: string) => toJakartaWallClock(iso);
  const start = startsAt ? fmt(startsAt) : null;
  const end = endsAt ? fmt(new Date(Date.parse(endsAt) - 1).toISOString()) : null;
  // Indonesia memakai singkatan bulan yang sama seperti sebelumnya ("Agt"); bahasa lain lewat Intl.
  const dm = (p: NonNullable<typeof start>) =>
    locale === "id"
      ? `${p.day} ${MONTHS_ID_SHORT[p.month]}`
      : new Intl.DateTimeFormat(LOCALE_TAG[locale as Locale] ?? locale, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }).format(new Date(Date.UTC(p.year, p.month, p.day)));
  if (start && end) {
    return start.month === end.month && start.year === end.year
      ? t("sameMonth", { start: locale === "id" ? start.day : dm(start), end: dm(end) })
      : t("range", { start: dm(start), end: dm(end) });
  }
  if (start) return t("from", { date: dm(start) });
  if (end) return t("until", { date: dm(end) });
  return t("unlimited");
}

function StatusBadge({ status }: { status: VoucherStatus }) {
  const t = useTranslations("promo.voucherStatus");
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-xs font-medium",
        status === "Aktif" ? "bg-primary text-primary-foreground border-primary" : "text-muted-foreground",
      )}
    >
      {t(status)}
    </span>
  );
}

function Usage({ used, quota }: { used: number; quota: number | null }) {
  const t = useTranslations("promo.voucherList");
  if (quota == null) return <span>{used}</span>;
  return (
    <span className="flex flex-col gap-1">
      <span>
        {t("usedOf", { used, quota })}
      </span>
      <span className="bg-muted block h-1 w-24 overflow-hidden rounded-full">
        <span className="bg-primary block h-full" style={{ width: `${Math.min(100, (used / quota) * 100)}%` }} />
      </span>
    </span>
  );
}

function CodeCell({ voucher }: { voucher: Voucher }) {
  const t = useTranslations("promo.voucherList");
  return (
    <span className="flex flex-col">
      <span className="font-mono font-medium">{voucher.code}</span>
      <span className="text-muted-foreground text-xs">
        {voucher.visibility === "PUBLIC" ? t("public") : t("secret")}
      </span>
    </span>
  );
}

const rp = (value: number) => formatRupiah(value).replace(/\s/g, "");

/** Ringkasan potongan; teks Indonesia identik dengan voucherSummary di lib/booking/voucher. */
function summary(
  voucher: Pick<Voucher, "kind" | "value" | "max_discount" | "min_spend">,
  t: ReturnType<typeof useTranslations<"promo.voucherSummary">>,
): string {
  const head =
    voucher.kind === "PERCENT"
      ? t("percent", { value: Number(voucher.value) }) +
        (voucher.max_discount != null ? t("maxDiscount", { amount: rp(Number(voucher.max_discount)) }) : "")
      : t("fixed", { amount: rp(Number(voucher.value)) });
  return voucher.min_spend != null ? head + t("minSpend", { amount: rp(Number(voucher.min_spend)) }) : head;
}

export function VoucherList({
  rows,
  services,
  monthDiscount,
  monthBookings,
}: {
  rows: VoucherRow[];
  services: ServiceOption[];
  monthDiscount: number;
  monthBookings: number;
}) {
  const t = useTranslations("promo.voucherList");
  const tv = useTranslations("promo.validity");
  const ts = useTranslations("promo.voucherSummary");
  const locale = useLocale();
  const isMobile = useIsMobile();
  // undefined = tertutup, null = voucher baru, objek = ubah.
  const [editing, setEditing] = useState<Voucher | null | undefined>(undefined);
  const open = editing !== undefined;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{t("heading")}</h2>
          <p className="text-muted-foreground text-sm">{t("description")}</p>
          {monthBookings > 0 ? (
            <p className="text-sm">
              {t("monthStats", { amount: rp(monthDiscount), count: monthBookings })}
            </p>
          ) : null}
        </div>
        <Button onClick={() => setEditing(null)} className="min-h-11">
          <Plus /> {t("create")}
        </Button>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border p-6">
          <p className="text-muted-foreground text-sm">
            {t("empty")}
          </p>
          <Button variant="outline" onClick={() => setEditing(null)} className="min-h-11">
            {t("create")}
          </Button>
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-lg border md:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-muted-foreground text-left">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("colCode")}</th>
                  <th className="px-4 py-2 font-medium">{t("colDiscount")}</th>
                  <th className="px-4 py-2 font-medium">{t("colUsed")}</th>
                  <th className="px-4 py-2 font-medium">{t("colValid")}</th>
                  <th className="px-4 py-2 font-medium">{t("colStatus")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ voucher, used, status }) => (
                  <tr
                    key={voucher.id}
                    className="hover:bg-muted/40 cursor-pointer border-t"
                    onClick={() => setEditing(voucher)}
                  >
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        className="text-left"
                        aria-label={t("edit", { code: voucher.code })}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditing(voucher);
                        }}
                      >
                        <CodeCell voucher={voucher} />
                      </button>
                    </td>
                    <td className="px-4 py-3">{summary(voucher, ts)}</td>
                    <td className="px-4 py-3">
                      <Usage used={used} quota={voucher.quota} />
                    </td>
                    <td className="px-4 py-3">{validityLabel(voucher.starts_at, voucher.ends_at, tv, locale)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="flex flex-col gap-3 md:hidden">
            {rows.map(({ voucher, used, status }) => (
              <li key={voucher.id}>
                <button
                  type="button"
                  onClick={() => setEditing(voucher)}
                  aria-label={t("edit", { code: voucher.code })}
                  className="flex min-h-11 w-full flex-col gap-2 rounded-lg border p-4 text-left"
                >
                  <span className="flex items-start justify-between gap-2">
                    <CodeCell voucher={voucher} />
                    <StatusBadge status={status} />
                  </span>
                  <span className="text-sm">{summary(voucher, ts)}</span>
                  <span className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-sm">
                    <Usage used={used} quota={voucher.quota} />
                    <span>{validityLabel(voucher.starts_at, voucher.ends_at, tv, locale)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <Sheet open={open} onOpenChange={(next) => !next && setEditing(undefined)}>
        <SheetContent
          side={isMobile ? "bottom" : "right"}
          className="max-h-[90dvh] overflow-y-auto data-[side=right]:sm:max-w-md"
        >
          <SheetHeader>
            <SheetTitle>{editing ? t("sheetEdit") : t("create")}</SheetTitle>
            <SheetDescription>{t("description")}</SheetDescription>
          </SheetHeader>
          {open ? (
            <VoucherForm
              key={editing?.id ?? "baru"}
              voucher={editing ?? null}
              services={services}
              onDone={() => setEditing(undefined)}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
