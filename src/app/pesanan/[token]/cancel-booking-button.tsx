"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { ROUTES } from "@/lib/routes";

/** Pelanggan membatalkan booking sendiri; kebijakan ditegakkan RPC, dialog hanya menampilkannya. */
export function CancelBookingButton({ token, policy }: { token: string; policy: string[] }) {
  const router = useRouter();
  const t = useTranslations("order.cancel");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 409: keadaan booking berubah. Dialog tetap terbuka menampilkan pesannya; tampilan dimuat ulang saat ditutup.
  const [stale, setStale] = useState(false);

  function onOpenChange(next: boolean) {
    if (busy) return;
    setOpen(next);
    if (!next) {
      setError(null);
      if (stale) router.refresh();
    }
  }

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(ROUTES.bookingCancelApi(token), { method: "POST" });
      if (response.ok) {
        setOpen(false);
        router.refresh();
      } else {
        const body: unknown = await response.json().catch(() => null);
        setError(
          body && typeof body === "object" && "error" in body && typeof body.error === "string"
            ? body.error
            : t("failed"),
        );
        if (response.status === 409) setStale(true);
      }
    } catch {
      setError(t("offline"));
    }
    setBusy(false);
  }

  return (
    <>
      <Button type="button" variant="destructive" className="min-h-11 w-full" onClick={() => setOpen(true)}>
        {t("button")}
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription asChild>
              <div className="flex flex-col gap-2">
                {policy.map((line) => (
                  <p key={line}>{line}</p>
                ))}
                <p>{t("released")}</p>
              </div>
            </DialogDescription>
          </DialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-pretty">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => onOpenChange(false)} disabled={busy}>
              {t("back")}
            </Button>
            <Button type="button" variant="destructive" className="min-h-11" onClick={cancel} disabled={busy}>
              {busy ? <Spinner aria-hidden /> : null}
              {t("confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
