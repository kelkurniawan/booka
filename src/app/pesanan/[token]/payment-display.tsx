"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, ExternalLink, Smartphone } from "lucide-react";
import QRCode from "qrcode";

import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { METHOD_INFO, type PaymentMethod } from "@/lib/payments/methods";
import type { PaymentDisplay } from "@/lib/payments/types";
import { cn } from "@/lib/utils";

import { isSafeLink } from "./method-ui";

const VA_HOW: { label: string; steps: (bank: string, amount: string) => string[] }[] = [
  {
    label: "m-banking",
    steps: (bank, amount) => [
      `Buka aplikasi m-banking ${bank}.`,
      "Pilih Transfer, lalu Virtual Account.",
      "Masukkan nomor di atas dan periksa nama merchant.",
      `Bayar tepat ${amount}. Halaman ini berubah otomatis.`,
    ],
  },
  {
    label: "ATM",
    steps: () => [
      "Masukkan kartu dan PIN.",
      "Pilih Transfer, lalu Virtual Account.",
      "Masukkan nomor di atas, lalu konfirmasi.",
      "Simpan struk sampai halaman ini berubah.",
    ],
  },
  {
    label: "Internet banking",
    steps: () => [
      "Masuk ke internet banking.",
      "Pilih Transfer ke Virtual Account.",
      "Masukkan nomor di atas, lalu konfirmasi.",
      "Halaman ini berubah otomatis setelah dana masuk.",
    ],
  },
];

/** QR dari payload mentah (dirender di browser) atau dari URL gambar milik gateway. */
export function QrImage({ payload, label, saveName }: { payload: string; label: string; saveName?: string }) {
  const isUrl = /^https?:\/\//i.test(payload);
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (isUrl) return;
    let cancelled = false;
    QRCode.toString(payload, { type: "svg", errorCorrectionLevel: "M", margin: 4, color: { dark: "#000000", light: "#ffffff" } })
      .then((out) => {
        if (!cancelled) setSvg(out.replace("<svg ", `<svg role="img" aria-label="${label}" `));
      })
      .catch((error) => {
        console.error("[payment-display] gagal merender QR", { error });
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [payload, isUrl, label]);

  const href = isUrl ? payload : svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null;
  return (
    <div className="flex w-full max-w-[320px] flex-col items-center gap-2">
      {isUrl ? (
        // Host gambar milik gateway dan berbeda per merchant, jadi tidak lewat next/image.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={payload} alt={label} className="h-auto w-full rounded-md bg-white" />
      ) : svg ? (
        <div className="w-full rounded-md bg-white [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : failed ? (
        <div role="img" aria-label="Gagal menampilkan kode QR pembayaran" className="border-border flex flex-col gap-2 border border-dashed p-4 text-center">
          <p className="text-sm text-pretty">Kode QR gagal ditampilkan. Muat ulang halaman ini.</p>
        </div>
      ) : (
        <div className="bg-muted aspect-square w-full animate-pulse rounded-md" aria-hidden />
      )}
      {href && saveName ? (
        <Button asChild variant="outline" size="sm" className="min-h-11">
          <a href={href} download={saveName} target={isUrl ? "_blank" : undefined} rel="noopener noreferrer">
            <Download aria-hidden />
            Simpan QR
          </a>
        </Button>
      ) : null}
    </div>
  );
}

function CopyNumber({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard ditolak: nomor tetap terlihat dan bisa disalin manual.
    }
  }
  return (
    <Button type="button" variant="outline" onClick={copy} className="min-h-11">
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      <span aria-live="polite">{copied ? "Tersalin" : "Salin nomor"}</span>
    </Button>
  );
}

const groupDigits = (n: string) => n.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();

/** Cara bayar untuk satu kode aktif: QR, nomor VA, dompet digital, atau halaman gateway. */
export function PaymentDisplayView({ display, method, amount }: { display: PaymentDisplay; method: PaymentMethod; amount: number }) {
  const name = METHOD_INFO[method].label;
  const rupiah = formatRupiah(amount);
  const [how, setHow] = useState(0);

  if (display.kind === "qr") {
    return (
      <div className="flex w-full flex-col items-center gap-4">
        <QrImage payload={display.qrString} label="Kode QR QRIS untuk membayar booking ini" saveName="qris.svg" />
        <ol className="text-muted-foreground flex w-full list-decimal flex-col gap-1 pl-5 text-sm text-pretty">
          <li>Buka aplikasi e-wallet atau m-banking, lalu pilih Scan QRIS.</li>
          <li>Pindai kode di atas dan pastikan nominalnya sesuai.</li>
          <li>Halaman ini berubah otomatis setelah pembayaran diterima.</li>
        </ol>
      </div>
    );
  }

  if (display.kind === "va") {
    const steps = VA_HOW[how].steps(display.bank, rupiah);
    return (
      <div className="flex w-full flex-col gap-4">
        <div className="border-border bg-card flex flex-col gap-2 rounded-[var(--radius)] border p-4">
          <p className="text-muted-foreground text-sm">Nomor Virtual Account {display.bank}</p>
          {display.billerCode ? <p className="text-muted-foreground text-sm">Kode perusahaan {display.billerCode}</p> : null}
          <p className="font-mono text-2xl font-semibold tracking-wider break-all">{groupDigits(display.number)}</p>
          <CopyNumber value={display.number} />
          <p className="text-muted-foreground text-sm text-pretty">Transfer tepat {rupiah} agar langsung terverifikasi</p>
        </div>
        <section className="flex flex-col gap-2">
          <h3 className="font-medium">Cara bayar</h3>
          <div role="tablist" aria-label="Cara bayar" className="flex flex-wrap gap-2">
            {VA_HOW.map((t, i) => (
              <button
                key={t.label}
                type="button"
                role="tab"
                aria-selected={how === i}
                onClick={() => setHow(i)}
                className={cn(
                  "min-h-11 rounded-full border px-3 text-sm font-semibold",
                  how === i ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <ol className="text-muted-foreground flex list-decimal flex-col gap-1 pl-5 text-sm text-pretty">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>
      </div>
    );
  }

  if (display.kind === "wallet") {
    const qr = display.qrString;
    return (
      <div className="flex w-full flex-col items-center gap-4">
        {method === "ovo" ? (
          <div className="border-border bg-card flex w-full flex-col items-center gap-1 rounded-[var(--radius)] border p-4 text-center">
            <Smartphone className="size-8" aria-hidden />
            <p className="font-medium">Cek notifikasi di aplikasi OVO</p>
            <p className="text-muted-foreground text-sm text-pretty">
              {display.pushedTo ? `Kami mengirim tagihan ke ${display.pushedTo}. ` : ""}Setujui pembayaran di aplikasi, lalu kembali ke halaman ini.
            </p>
          </div>
        ) : null}
        {isSafeLink(display.deeplink) ? (
          <div className="flex w-full flex-col gap-1">
            <Button asChild className="min-h-11 w-full">
              <a href={display.deeplink}>
                <ExternalLink aria-hidden />
                Buka aplikasi {name}
              </a>
            </Button>
            <p className="text-muted-foreground text-center text-sm text-pretty">Setujui pembayaran di aplikasi, lalu kembali ke halaman ini.</p>
          </div>
        ) : null}
        {qr ? (
          <div className="hidden w-full flex-col items-center gap-2 md:flex">
            <p className="font-medium">Bayar dari komputer?</p>
            <p className="text-muted-foreground text-center text-sm text-pretty">Pindai kode QR di bawah dengan aplikasi {name} di HP Anda.</p>
            <QrImage payload={qr} label={`QR ${name}`} />
          </div>
        ) : null}
      </div>
    );
  }

  const hostedText =
    method === "card"
      ? "Isi data kartu di halaman aman gateway. Setelah selesai, Anda kembali ke Marky otomatis."
      : "Anda akan mendapat kode bayar untuk ditunjukkan ke kasir. Simpan kodenya sebelum ke gerai.";
  return (
    <div className="flex w-full flex-col gap-3">
      <p className="text-sm text-pretty">{hostedText}</p>
      {isSafeLink(display.url, { webOnly: true }) ? (
        <Button asChild className="min-h-11 w-full">
          <a href={display.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden />
            Lanjut ke halaman pembayaran aman
          </a>
        </Button>
      ) : (
        <p role="alert" className="text-destructive text-sm">Tautan pembayaran tidak valid. Pilih metode lain atau hubungi merchant.</p>
      )}
      <p className="text-muted-foreground text-sm text-pretty">
        Data kartu diisi di halaman gateway pembayaran merchant, tidak pernah lewat Marky.
      </p>
    </div>
  );
}
