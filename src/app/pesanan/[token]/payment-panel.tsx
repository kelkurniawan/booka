"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatRupiah, formatTime } from "@/lib/format";
import { METHOD_INFO, type PaymentMethod } from "@/lib/payments/methods";
import type { PaymentView } from "@/lib/payments/booking-payment";
import { ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

import { GROUP_TITLES, METHOD_SHORT, METHOD_SUB, shouldAutoStartQris } from "./method-ui";
import { PaymentDisplayView } from "./payment-display";

const FALLBACK_ERROR = "Gagal menyiapkan pembayaran, silakan coba lagi.";

type Props = {
  token: string;
  merchantName: string;
  /** Nominal yang dibayar sekarang (DP atau penuh). */
  amount: number;
  /** Sisa yang dibayar di tempat (0 bila tidak ada). */
  amountOnSite: number;
  /** Metode yang bisa dipakai booking ini, urutan katalog. */
  methods: PaymentMethod[];
  /** Metode terpilih awal (utama merchant, atau satu-satunya); null = pelanggan memilih. */
  defaultMethod: PaymentMethod | null;
  /** Kode bayar PENDING yang sudah ada. */
  initial: PaymentView | null;
  /** Cara bayar booking; REQUEST tidak membuat QRIS otomatis. */
  paymentMode: string;
};

function Chip({ method }: { method: PaymentMethod }) {
  return (
    <span className="bg-muted text-foreground flex size-10 shrink-0 items-center justify-center rounded-md text-xs font-semibold">
      {METHOD_SHORT[method]}
    </span>
  );
}

function MethodRow({ method, selected, isDefault, onPick }: { method: PaymentMethod; selected: boolean; isDefault: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onPick}
      className={cn(
        "bg-card flex min-h-14 w-full items-center gap-3 rounded-[var(--radius)] border p-3 text-left",
        selected ? "border-primary border-2" : "border-border",
      )}
    >
      <Chip method={method} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium text-balance">{METHOD_INFO[method].label}</span>
        <span className="text-muted-foreground text-sm">{METHOD_SUB[method]}</span>
      </span>
      {isDefault ? <span className="text-muted-foreground text-xs font-medium">Utama</span> : null}
      <span aria-hidden className={cn("size-5 shrink-0 rounded-full border-2", selected ? "border-primary border-[6px]" : "border-border")} />
    </button>
  );
}

/**
 * Pelanggan memilih cara bayar lalu membayar di halaman ini (QRIS, VA, dompet
 * digital, atau halaman gateway). Kode dibuat di server lewat rute bayar;
 * panel hanya menampilkannya. Status lunas atau kedaluwarsa tetap ditangani
 * polling BookingLiveStatus di atasnya.
 */
export function PaymentPanel({ token, merchantName, amount, amountOnSite, methods, defaultMethod, initial, paymentMode }: Props) {
  const router = useRouter();
  const onlyQris = methods.length === 1 && methods[0] === "qris";
  const autoStart = shouldAutoStartQris(methods, initial !== null, paymentMode);
  const [view, setView] = useState<PaymentView | null>(initial);
  const [selected, setSelected] = useState<PaymentMethod | null>(defaultMethod);
  const [showAll, setShowAll] = useState(defaultMethod === null);
  const [changing, setChanging] = useState(false);
  // Merchant hanya QRIS: kode dibuat otomatis, sama seperti alur lama.
  const [busy, setBusy] = useState(autoStart);
  const [error, setError] = useState<string | null>(null);
  const autoStarted = useRef(false);

  async function request(method: PaymentMethod) {
    try {
      const response = await fetch(ROUTES.bookingPay(token), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (response.ok && body && typeof body === "object" && "payment" in body) {
        setView(body.payment as PaymentView);
        setChanging(false);
      } else {
        // Pesan dari rute ditampilkan apa adanya.
        setError(body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : FALLBACK_ERROR);
      }
    } catch {
      setError("Gagal menyiapkan pembayaran, periksa koneksi lalu coba lagi.");
    }
    setBusy(false);
  }

  function start(method: PaymentMethod) {
    if (busy) return;
    setBusy(true);
    setError(null);
    void request(method);
  }

  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    void request("qris");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hanya sekali saat dipasang
  }, []);

  if (view && !changing) {
    const name = METHOD_INFO[view.method].label;
    return (
      <div className="flex flex-col items-center gap-4">
        <div className="flex w-full items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Chip method={view.method} />
            <div className="flex flex-col">
              <span className="font-medium">{name}</span>
              <span className="text-muted-foreground text-sm">{merchantName}</span>
            </div>
          </div>
          <span className="text-sm font-medium">Menunggu pembayaran</span>
        </div>

        <PaymentDisplayView display={view.display} method={view.method} amount={view.amount} />

        <div className="flex flex-col items-center">
          <span className="text-muted-foreground text-sm">Total dibayar</span>
          <span className="text-2xl font-semibold">{formatRupiah(view.amount)}</span>
        </div>
        <p className="text-muted-foreground text-center text-sm">Bayar sebelum {formatTime(view.expiresAt)} WIB</p>

        <div className="flex w-full flex-col gap-2">
          <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => router.refresh()}>
            Sudah bayar? Cek status
          </Button>
          {methods.length > 1 ? (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 w-full"
              onClick={() => {
                setError(null);
                setSelected(view.method);
                setShowAll(true);
                setChanging(true);
              }}
            >
              Ganti metode pembayaran
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  // Permintaan yang disetujui, merchant hanya QRIS: kode dibuat setelah pelanggan mengetuk Bayar.
  if (onlyQris && !autoStart) {
    return (
      <div className="flex w-full flex-col items-center gap-2">
        <Button type="button" className="min-h-11 w-full" disabled={busy} onClick={() => start("qris")}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Bayar {formatRupiah(amount)}
        </Button>
        {error ? (
          <p role="alert" className="text-destructive text-sm text-pretty">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  // Merchant hanya QRIS tanpa kode: menyiapkan, atau gagal dengan tombol coba lagi.
  if (onlyQris) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        {busy ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Menyiapkan kode pembayaran...
          </p>
        ) : (
          <>
            {error ? (
              <p role="alert" className="text-destructive text-sm text-pretty">
                {error}
              </p>
            ) : null}
            <Button type="button" className="min-h-11 w-full" onClick={() => start("qris")}>
              Coba lagi
            </Button>
          </>
        )}
      </div>
    );
  }

  if (methods.length === 0) {
    return (
      <p role="alert" className="text-sm text-pretty">
        Metode pembayaran belum tersedia. Muat ulang halaman ini atau hubungi {merchantName}.
      </p>
    );
  }

  const defaultOnly = !showAll && defaultMethod !== null && methods.includes(defaultMethod);
  const payLabel = selected ? `Bayar ${formatRupiah(amount)} dengan ${METHOD_INFO[selected].label}` : "Pilih metode pembayaran";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-center">
        <span className="text-muted-foreground text-sm">{amountOnSite > 0 ? "DP dibayar sekarang" : "Yang perlu dibayar"}</span>
        <span className="text-2xl font-semibold">{formatRupiah(amount)}</span>
        {amountOnSite > 0 ? (
          <span className="text-muted-foreground text-sm">Sisa {formatRupiah(amountOnSite)} dibayar di tempat</span>
        ) : null}
      </div>
      <h2 className="font-medium">Metode pembayaran</h2>
      {changing ? (
        <p className="text-muted-foreground text-sm text-pretty">Mengganti metode membatalkan kode pembayaran ini dan membuat yang baru.</p>
      ) : null}

      <div role="radiogroup" aria-label="Metode pembayaran" className="flex flex-col gap-4">
        {defaultOnly && defaultMethod ? (
          <div className="flex flex-col gap-2">
            <MethodRow method={defaultMethod} selected={selected === defaultMethod} isDefault={false} onPick={() => setSelected(defaultMethod)} />
            <p className="text-muted-foreground text-sm text-pretty">Metode ini dipilih oleh {merchantName}. Anda tetap bisa memakai metode lain.</p>
            {methods.length > 1 ? (
              <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => setShowAll(true)}>
                Pilih metode lain ({methods.length - 1})
              </Button>
            ) : null}
          </div>
        ) : (
          GROUP_TITLES.map(({ group, title }) => {
            const items = methods.filter((m) => METHOD_INFO[m].group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} className="flex flex-col gap-2">
                <h3 className="text-muted-foreground text-sm font-medium">{title}</h3>
                {items.map((m) => (
                  <MethodRow key={m} method={m} selected={selected === m} isDefault={m === defaultMethod} onPick={() => setSelected(m)} />
                ))}
              </div>
            );
          })
        )}
      </div>

      <p className="text-muted-foreground text-sm text-pretty">
        Pembayaran langsung masuk ke akun {merchantName}. Tanpa biaya tambahan untuk Anda.
      </p>
      {error ? (
        <p role="alert" className="text-destructive text-sm text-pretty">
          {error}
        </p>
      ) : null}
      <Button type="button" className="min-h-11 w-full" disabled={!selected || busy} onClick={() => selected && start(selected)}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {payLabel}
      </Button>
      {changing && view ? (
        <Button type="button" variant="ghost" className="min-h-11 w-full" onClick={() => setChanging(false)}>
          Kembali ke kode pembayaran
        </Button>
      ) : null}
    </div>
  );
}
