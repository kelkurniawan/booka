"use client";

import { Link2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { markGuideStep } from "@/app/dashboard/guide-actions";
import { Button } from "@/components/ui/button";

/** Tombol ikon 44px (HP) yang menyalin tautan halaman booking; dengan `label` jadi tombol teks di semua layar. */
export function CopyLinkButton({ path, label }: { path: string; label?: string }) {
  const t = useTranslations("today");
  async function copy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      toast.success(t("linkCopied"));
      void markGuideStep("SHARE"); // tanda ini opsional, salin tetap berhasil bila gagal
    } catch {
      toast(t("linkCopyFailed"));
    }
  }
  if (label) {
    return (
      <Button className="h-11" onClick={copy}>
        {label}
      </Button>
    );
  }
  return (
    <Button variant="outline" className="size-11 md:hidden" onClick={copy}>
      <Link2 aria-hidden="true" />
      <span className="sr-only">{t("copyLink")}</span>
    </Button>
  );
}
