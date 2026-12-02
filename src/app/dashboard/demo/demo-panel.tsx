"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import type { DemoActionResult } from "@/lib/demo/owner";
import { DEMO_SECTOR_INFO, type DemoSector } from "@/lib/demo/sectors";
import { ROUTES } from "@/lib/routes";

import { createDemoAccount, enterDemoAccount, resetDemoAccount } from "./actions";

type Action = "create" | "enter" | "reset";

const RUN: Record<Action, (sector: DemoSector) => Promise<DemoActionResult>> = {
  create: createDemoAccount,
  enter: enterDemoAccount,
  reset: resetDemoAccount,
};

const DONE: Record<Action, string> = {
  create: "Akun demo dibuat.",
  enter: "",
  reset: "Data demo disiapkan ulang.",
};

export function DemoPanel({ sectors }: { sectors: { sector: DemoSector; created: boolean }[] }) {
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
        toast.error("Gagal menjalankan aksi demo. Coba lagi.");
        return;
      } finally {
        setRunning(null);
      }
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      if (DONE[action]) toast.success(DONE[action]);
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
                    <span className="font-medium">{info.label}</span>
                    {created ? <Badge>Siap</Badge> : <Badge variant="outline">Belum dibuat</Badge>}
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
                      {button("enter", "Masuk", "default")}
                      {button("reset", "Siapkan ulang", "outline")}
                    </>
                  ) : (
                    button("create", "Buat", "default")
                  )}
                </div>
              </div>
              {noSandbox === sector ? (
                <Alert>
                  <AlertDescription>
                    Pasang kunci sandbox di akun utama dulu. Data demo sudah disiapkan, tetapi pembayaran
                    di akun ini belum bisa dicoba sampai kunci sandbox terpasang, lalu tekan Siapkan ulang.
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
