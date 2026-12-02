"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Copy, KeyRound, Link2, ShieldCheck, Unlink } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { formatDateTime } from "@/lib/format";
import type { PaymentConnection, PaymentProvider } from "@/types/database";

import { disconnectProvider } from "./actions";
import { ManualKeyDialog } from "./manual-key-dialog";
import { PROVIDER_META } from "./payment-state";

// Kunci katalog `payments.provider.*` untuk label jalur koneksi dan environment.
const CONNECTION_MODE_KEY = { MANUAL_KEY: "modeManual", OAUTH: "modeOauth" } as const satisfies Record<
  PaymentConnection["connection_mode"],
  string
>;

const ENVIRONMENT_KEY = { SANDBOX: "envSandbox", PRODUCTION: "envProduction" } as const satisfies Record<
  PaymentConnection["environment"],
  string
>;

export function ProviderCard({
  provider,
  connection,
  maskedCredential,
  isUsedForBooking,
  oauthAvailable,
  liveOnly,
  webhookUrl,
}: {
  provider: PaymentProvider;
  connection: PaymentConnection | null;
  /** Maksimal 4 karakter terakhir Server Key/token -- lihat maskCredential(). TIDAK PERNAH kredensial penuh. */
  maskedCredential: string | null;
  /**
   * True kalau provider ini yang dipakai POST /api/bookings untuk booking
   * baru -- lihat selectActiveConnection di
   * src/lib/payments/select-connection.ts. Pemanggil (page.tsx) hanya
   * menyalakannya kalau merchant punya lebih dari satu koneksi ACTIVE;
   * kalau cuma satu, tidak ada ambiguitas yang perlu dijelaskan lewat badge.
   */
  isUsedForBooking: boolean;
  /**
   * False selama kredensial partner OAuth provider ini belum diisi di env.
   * Tombolnya disembunyikan alih-alih ditampilkan lalu berakhir di pesan
   * "belum aktif" -- jalan buntu yang membuat merchant mengira Marky rusak.
   */
  oauthAvailable: boolean;
  /** True di produksi tanpa ALLOW_SANDBOX_PAYMENTS: kunci uji ditolak (BK108). */
  liveOnly: boolean;
  /** URL webhook Marky untuk provider ini, lihat src/lib/payments/webhook-url.ts. */
  webhookUrl: string;
}) {
  const t = useTranslations("payments.provider");
  const tc = useTranslations("common");
  const locale = useLocale();
  const meta = PROVIDER_META[provider];
  const isActive = connection?.status === "ACTIVE";
  const isTestMode = isActive && connection?.environment === "SANDBOX";
  // Koneksi uji lama di produksi: charge ditolak (BK108), merchant harus ganti kunci.
  const sandboxBlocked = isTestMode && liveOnly;

  /**
   * Peringatan "pembayaran sedang gagal" -- lihat insiden di komentar
   * migration 20260819000300_payment_connection_charge_health.sql: koneksi
   * ACTIVE tapi charge selalu ditolak gateway tidak boleh terus tampil
   * seperti badge hijau biasa. Aktif kalau ada penolakan tercatat DAN belum
   * ada charge sukses SESUDAH penolakan itu -- gagal lalu sukses lagi
   * sesudahnya berarti sudah pulih (lihat komentar last_charge_success_at
   * di src/types/database.ts).
   */
  const chargeFailing =
    isActive &&
    connection?.last_charge_error_at != null &&
    (connection.last_charge_success_at == null ||
      new Date(connection.last_charge_success_at).getTime() <=
        new Date(connection.last_charge_error_at).getTime());

  const [manualKeyOpen, setManualKeyOpen] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnectPending, startDisconnect] = useTransition();

  async function copyWebhookUrl() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      toast.success(t("webhookCopied"));
    } catch {
      toast(t("webhookCopyFailed"));
    }
  }

  function handleDisconnect() {
    startDisconnect(async () => {
      const result = await disconnectProvider(provider);
      if (result.ok) {
        toast.success(t("disconnected", { name: meta.name }));
        setDisconnectOpen(false);
      } else {
        toast.error(result.message ?? t("disconnectFailed"));
      }
    });
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{meta.name}</CardTitle>
          <CardDescription>{t("description", { name: meta.name })}</CardDescription>
          <CardAction className="flex flex-col items-end gap-1">
            {sandboxBlocked ? (
              <Badge variant="destructive">
                <AlertTriangle /> {t("badgeBlocked")}
              </Badge>
            ) : isActive && chargeFailing ? (
              <Badge variant="destructive">
                <AlertTriangle /> {t("badgeFailing")}
              </Badge>
            ) : isActive ? (
              <Badge variant="secondary">
                <ShieldCheck /> {t("badgeConnected")}
              </Badge>
            ) : connection ? (
              <Badge variant="destructive">{t("badgeDisconnected")}</Badge>
            ) : (
              <Badge variant="outline">{t("badgeNotConnected")}</Badge>
            )}
            {isTestMode && !liveOnly ? <Badge variant="outline">{t("badgeTestMode")}</Badge> : null}
            {isActive && isUsedForBooking ? (
              <Badge variant="default">{t("badgeUsedForBooking")}</Badge>
            ) : null}
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-2 text-sm">
          {sandboxBlocked ? (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle>{t("blockedTitle")}</AlertTitle>
              <AlertDescription>
                <p>{t("blockedBody1", { name: meta.name })}</p>
                <p>{t("blockedBody2", { name: meta.name })}</p>
              </AlertDescription>
            </Alert>
          ) : null}
          {connection && chargeFailing && !sandboxBlocked ? (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle>{t("failingTitle")}</AlertTitle>
              <AlertDescription>
                <p>{t("failingBody", { name: meta.name })}</p>
                <p>{t("failingMessage", { name: meta.name, error: connection.last_charge_error ?? "" })}</p>
                <p>{t("lastFailed", { time: formatDateTime(connection.last_charge_error_at!, locale) })}</p>
                {connection.environment === "SANDBOX" ? <p>{t("sandboxNote", { name: meta.name })}</p> : null}
              </AlertDescription>
            </Alert>
          ) : null}
          {connection ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t("modeLabel")}</span>
                <span className="font-medium">{t(CONNECTION_MODE_KEY[connection.connection_mode])}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t("environment")}</span>
                <Badge variant={connection.environment === "PRODUCTION" ? "default" : "outline"}>
                  {t(ENVIRONMENT_KEY[connection.environment])}
                </Badge>
              </div>
              {maskedCredential ? (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("credentialLabel")}</span>
                  <span className="font-mono">{maskedCredential}</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t("connectedSince")}</span>
                <span>{formatDateTime(connection.connected_at, locale)}</span>
              </div>
            </>
          ) : (
            <p className="text-muted-foreground">{t("notConnectedBody", { name: meta.name })}</p>
          )}
          <div className="mt-2 flex flex-col gap-1.5 border-t pt-3">
            <span className="text-muted-foreground">{t("webhookLabel")}</span>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1.5 text-xs">
                {webhookUrl}
              </code>
              <Button variant="outline" size="icon" onClick={copyWebhookUrl}>
                <Copy aria-hidden="true" />
                <span className="sr-only">{t("copyWebhookAria", { name: meta.name })}</span>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {provider === "XENDIT" ? t("webhookHelpXendit") : t("webhookHelpMidtrans")}
            </p>
          </div>
        </CardContent>

        <CardFooter className="flex flex-wrap gap-2">
          {isActive ? (
            <Button variant="outline" onClick={() => setDisconnectOpen(true)}>
              <Unlink /> {t("disconnect")}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => setManualKeyOpen(true)}>
                <KeyRound /> {t("manualKey")}
              </Button>
              {oauthAvailable ? (
                <Button variant="secondary" asChild>
                  <a href={`/api/payments/${provider.toLowerCase()}/connect`}>
                    <Link2 /> {t("connectOauth")}
                  </a>
                </Button>
              ) : null}
            </>
          )}
        </CardFooter>
      </Card>

      <ManualKeyDialog
        open={manualKeyOpen}
        onOpenChange={setManualKeyOpen}
        provider={provider}
        liveOnly={liveOnly}
      />

      <Dialog open={disconnectOpen} onOpenChange={setDisconnectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("disconnectTitle", { name: meta.name })}</DialogTitle>
            <DialogDescription>{t("disconnectBody", { name: meta.name })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDisconnectOpen(false)}
              disabled={disconnectPending}
            >
              {tc("actions.cancel")}
            </Button>
            <Button variant="destructive" onClick={handleDisconnect} disabled={disconnectPending}>
              {disconnectPending ? <Spinner /> : null}
              {t("disconnect")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
