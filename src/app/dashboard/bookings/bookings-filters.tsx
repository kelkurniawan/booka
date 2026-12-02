"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

import { type PaymentGroup } from "@/lib/booking/payment-state";
import { cn } from "@/lib/utils";

import { type BookingsPayFilter, OWED_FILTER } from "./booking-state";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const PAY_GROUPS: PaymentGroup[] = ["LUNAS", "DP", "BELUM_BAYAR", "PERMINTAAN"];

/**
 * Kotak pencarian daftar booking (nama atau WhatsApp). `q` datang dari
 * page.tsx (nilai mentah dari URL, bukan hasil validasi Zod) supaya kotak
 * pencarian tetap menampilkan apa yang diketik merchant walau nilainya
 * ditolak validasi (mis. kepanjangan atau mengandung karakter terlarang).
 *
 * page.tsx me-render komponen ini dengan `key={q}` -- itu (bukan
 * `useEffect` yang men-setState prop ke state, yang dilarang aturan
 * react-hooks/set-state-in-effect) yang membuat `searchInput` ikut ter-reset
 * setiap kali `q` di URL berubah dari luar komponen ini (tombol
 * back/forward browser, atau tautan "reset filter" dari Empty state):
 * key berubah -> React me-remount komponen -> useState(q) di bawah jalan
 * ulang dengan nilai q yang baru.
 */
export function BookingsFilters({
  q,
  bayar,
  counts,
  withOwed = false,
}: {
  q: string;
  bayar: BookingsPayFilter | null;
  counts: Record<"ALL" | PaymentGroup, number> & { SISA?: number } | null;
  /** Chip SISA hanya di halaman Booking; Jadwal tidak memakainya. */
  withOwed?: boolean;
}) {
  const t = useTranslations("bookings");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [searchInput, setSearchInput] = useState(q);

  function navigate(next: Record<string, string>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    // Pencarian berubah -> selalu balik ke halaman 1, supaya tidak terdampar di
    // halaman yang jadi kosong akibat filter baru.
    params.delete("page");
    params.delete("b");
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate({ q: searchInput });
  }

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={handleSearchSubmit} className="flex flex-1 items-center gap-2">
        <Input
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder={t("filters.placeholder")}
          maxLength={80}
          aria-label={t("filters.searchAria")}
          data-tour="booking-search"
          className="h-11"
        />
        <Button type="submit" variant="outline" size="icon" aria-label={t("filters.search")} className="size-11">
          <Search />
        </Button>
      </form>
      <div role="group" aria-label={t("filters.payGroup")} className="flex flex-wrap gap-2">
        {(
          [
            [null, t("filters.all")],
            ...(PAY_GROUPS.map((g) => [g, t(`pay.${g}`)]) as [PaymentGroup, string][]),
            ...(withOwed ? [[OWED_FILTER, t("filters.owed")]] : []),
          ] as [BookingsPayFilter | null, string][]
        ).map(
          ([value, label]) => {
            const n = counts?.[value ?? "ALL"];
            return (
            <button
              key={label}
              type="button"
              aria-pressed={bayar === value}
              // SISA lintas tab: tab dilepas dari URL.
              onClick={() => navigate(value === OWED_FILTER ? { bayar: value, tab: "" } : { bayar: value ?? "" })}
              className={cn(
                "inline-flex h-11 items-center rounded-lg border px-3 text-sm",
                bayar === value ? "bg-foreground text-background border-foreground font-medium" : "text-muted-foreground",
              )}
            >
              {n === undefined ? label : `${label} (${n})`}
            </button>
            );
          },
        )}
      </div>
    </div>
  );
}
