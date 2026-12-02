"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { INVOICE_FORMATS, type InvoiceFormat } from "@/lib/invoice/doc";
import { cn } from "@/lib/utils";

import { PRINT_LABELS, type PrintToolbarLabels } from "./labels";

const STORAGE_KEY = "marky:invoice-format";

/**
 * Bilah format dan cetak; tidak ikut tercetak. Unduh PDF memakai dialog cetak
 * browser ("Simpan sebagai PDF"). Format terakhir diingat di perangkat supaya
 * kasir langsung mendapat struk saat membuka tanpa `?format=`.
 * Tanpa `format` dan `basePath` (halaman pelanggan) pilihan format tidak tampil:
 * struk kasir hanya untuk merchant, pelanggan selalu mendapat invoice A4.
 */
export function PrintToolbar({
  format,
  basePath,
  explicit = false,
  backHref,
  labels = PRINT_LABELS,
}: {
  format?: InvoiceFormat;
  /** Alamat halaman tanpa query; format ditambahkan sebagai `?format=`. */
  basePath?: string;
  /** Format datang dari URL; bila tidak, pakai format yang diingat. */
  explicit?: boolean;
  backHref: string;
  /** Tanpa prop: Indonesia. Halaman pelanggan mengirim printLabels(bahasa pengunjung), dashboard teks bahasa merchant. */
  labels?: PrintToolbarLabels;
}) {
  const router = useRouter();
  const hrefFor = (f: InvoiceFormat) => `${basePath}?format=${f}`;

  useEffect(() => {
    if (!format || !basePath) return;
    try {
      if (explicit) {
        localStorage.setItem(STORAGE_KEY, format);
        return;
      }
      const saved = INVOICE_FORMATS.find((f) => f === localStorage.getItem(STORAGE_KEY));
      if (saved && saved !== format) router.replace(`${basePath}?format=${saved}`);
    } catch {
      // Penyimpanan diblokir (mode privat): format bawaan tetap jalan.
    }
  }, [explicit, format, basePath, router]);

  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-neutral-100 p-3 text-sm text-neutral-950">
      {format && basePath ? (
        <div role="group" aria-label={labels.formatGroup} className="flex flex-wrap rounded-[10px] bg-neutral-200 p-[3px]">
          {INVOICE_FORMATS.map((f) => (
            <Link
              key={f}
              href={hrefFor(f)}
              replace
              aria-current={f === format ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center rounded-lg px-3 outline-none focus-visible:ring-2 focus-visible:ring-neutral-950",
                f === format ? "bg-white font-semibold text-neutral-950" : "text-neutral-700",
              )}
            >
              {labels[f]}
            </Link>
          ))}
        </div>
      ) : null}
      <div className="ml-auto flex flex-wrap gap-2">
        <Button asChild variant="ghost" className="min-h-11">
          <Link href={backHref}>{labels.back}</Link>
        </Button>
        <Button variant="outline" className="min-h-11 bg-white" onClick={() => window.print()}>
          {labels.print}
        </Button>
        <Button className="min-h-11" onClick={() => window.print()}>
          {labels.pdf}
        </Button>
      </div>
    </div>
  );
}
