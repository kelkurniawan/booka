"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Salin kode booking; teks berubah jadi "Tersalin" sebentar. */
export function CopyCodeButton({
  code,
  className,
  copyLabel = "Salin",
  copiedLabel = "Tersalin",
}: {
  code: string;
  className?: string;
  /** Halaman pengunjung memakai bawaan Indonesia; dashboard mengirim teks terjemahan. */
  copyLabel?: string;
  copiedLabel?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard ditolak (izin atau konteks tak aman): kode tetap terlihat dan bisa disalin manual.
    }
  }

  return (
    <Button type="button" variant="outline" onClick={copy} className={cn("h-11 min-w-24", className)}>
      {copied ? <Check /> : <Copy />}
      <span aria-live="polite">{copied ? copiedLabel : copyLabel}</span>
    </Button>
  );
}
