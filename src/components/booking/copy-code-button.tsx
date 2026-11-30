"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";

/** Salin kode booking; teks berubah jadi "Tersalin" sebentar. */
export function CopyCodeButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard ditolak (izin atau konteks tak aman): kode tetap terlihat dan bisa disalin manual.
    }
  }

  return (
    <Button type="button" variant="outline" onClick={copy} className="h-11 min-w-24">
      {copied ? <Check /> : <Copy />}
      <span aria-live="polite">{copied ? "Tersalin" : "Salin"}</span>
    </Button>
  );
}
