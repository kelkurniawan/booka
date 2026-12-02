"use client";

import { useTranslations } from "next-intl";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import type { DemoActionResult } from "@/lib/demo/owner";
import { errorText } from "@/lib/i18n-errors";
import { DEMO_SECTOR_INFO, type DemoSector } from "@/lib/demo/sectors";
import { ROUTES } from "@/lib/routes";

import { createDemoAccount, enterDemoAccount, resetDemoAccount } from "./actions";

type Action = "create" | "enter" | "reset";

const RUN: Record<Action, (sector: DemoSector) => Promise<DemoActionResult>> = {
  create: createDemoAccount,
  enter: enterDemoAccount,
  reset: resetDemoAccount,
};

/** Kunci teks toast sukses di namespace demo.panel; masuk berpindah halaman, jadi tanpa toast. */
const DONE: Record<Action, "created" | "resetDone" | null> = {
  create: "created",
  enter: null,
  reset: "resetDone",
};

export function DemoPanel({ sectors }: { sectors: { sector: DemoSector; created: boolean }[] }) {
  const t = useTranslations("demo.panel");
  const ts = useTranslations("demo.sectors");
  const te = useTranslations("errors");
  const [running, setRunning] = useState<{ sector: DemoSector; action: Action } | null>(null);
  const [noSandbox, setNoSandbox] = useState<DemoSector | null>(null);
  const [, startTransition] = useTransition();

  const run = (sector: DemoSector, action: Action) => {
    setRunning({ sector, action });
    startTransition(async () => {
      // Masuk yang berhasil berpindah halaman lewat redirect: janji aksi ditolak dengan galat
      // redirect Next yang wajib dilempar ulang supaya navigasinya jalan, bukan jadi toast galat.
      let result: DemoActionResult;
      try {
        result = await RUN[action](sector);
      } catch (error) {
        unstable_rethrow(error);
        toast.error(t("actionFailed"));
        return;
      } finally {
        setRunning(null);
      }
      if (!result.ok) {
        // Kode galat dari aksi, bukan teks Indonesia mentah.
        toast.error(errorText(te, result.error, "BK117"));
        return;
      }
      const done = DONE[action];
      if (done) toast.success(t(done));
      setNoSandbox(result.sandboxCopied === false ? sector : null);
    });
  };

  return (
    <Card className="max-w-3xl py-0">
      <CardContent className="divide-y px-0" data-tour="demo-accounts">
        {sectors.map(({ sector, created }) => {
          const info = DEMO_SECTOR_INFO[sector];
          const busy = running?.sector === sector;
          const button = (action: Action, label: string, variant: "default" | "outline") => (
            <Button
              variant={variant}
              className="max-md:h-11"
              disabled={running !== null}
              onClick={() => run(sector, action)}
            >
              {busy && running?.action === action ? <Spinner /> : null} {label}
            </Button>
          );
          return (
            <div key={sector} className="flex flex-col gap-3 px-4 py-4 md:px-6">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <div className="min-w-40 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{ts(sector)}</span>
                    {created ? <Badge>{t("ready")}</Badge> : <Badge variant="outline">{t("notCreated")}</Badge>}
                  </div>
                  {created ? (
                    <a
                      href={ROUTES.merchantPage(info.username)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-muted-foreground text-sm underline-offset-4 hover:underline"
                    >
                      /{info.username}
                    </a>
                  ) : (
                    <span className="text-muted-foreground text-sm">/{info.username}</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {created ? (
                    <>
                      {button("enter", t("enter"), "default")}
                      {button("reset", t("reset"), "outline")}
                    </>
                  ) : (
                    button("create", t("create"), "default")
                  )}
                </div>
              </div>
              {noSandbox === sector ? (
                <Alert>
                  <AlertDescription>
                    {t("noSandbox")}
                  </AlertDescription>
                </Alert>
              ) : null}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
