"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Copy, KeyRound, Link2, ShieldCheck, Unlink } from "lucide-react";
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

const CONNECTION_MODE_LABEL: Record<PaymentConnection["connection_mode"], string> = {
  MANUAL_KEY: "Server Key manual",
  OAUTH: "OAuth Connect",
};

const ENVIRONMENT_LABEL: Record<PaymentConnection["environment"], string> = {
  SANDBOX: "Sandbox",
  PRODUCTION: "Production",
};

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
      toast.success("URL notifikasi disalin");
    } catch {
      toast("Gagal menyalin. Salin URL secara manual.");
    }
  }

  function handleDisconnect() {
    startDisconnect(async () => {
      const result = await disconnectProvider(provider);
      if (result.ok) {
        toast.success(`Koneksi ${meta.name} diputuskan`);
        setDisconnectOpen(false);
      } else {
        toast.error(result.message ?? "Gagal memutuskan koneksi.");
      }
    });
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{meta.name}</CardTitle>
          <CardDescription>{meta.description}</CardDescription>
          <CardAction className="flex flex-col items-end gap-1">
            {sandboxBlocked ? (
              <Badge variant="destructive">
                <AlertTriangle /> Diblokir: kunci uji
              </Badge>
            ) : isActive && chargeFailing ? (
              <Badge variant="destructive">
                <AlertTriangle /> Pembayaran gagal
              </Badge>
            ) : isActive ? (
              <Badge variant="secondary">
                <ShieldCheck /> Terhubung
              </Badge>
            ) : connection ? (
              <Badge variant="destructive">Terputus</Badge>
            ) : (
              <Badge variant="outline">Belum terhubung</Badge>
            )}
            {isTestMode && !liveOnly ? <Badge variant="outline">Mode uji</Badge> : null}
            {isActive && isUsedForBooking ? (
              <Badge variant="default">Dipakai untuk booking baru</Badge>
            ) : null}
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-2 text-sm">
          {sandboxBlocked ? (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle>Pembayaran online dimatikan: koneksi ini memakai kunci uji</AlertTitle>
              <AlertDescription>
                <p>
                  Halaman Anda sudah tayang, jadi kunci uji (sandbox) {meta.name} tidak dipakai
                  untuk menagih pelanggan. Booking berbayar tidak bisa menampilkan QRIS sampai
                  Anda mengganti kunci.
                </p>
                <p>
                  Yang perlu dilakukan: putuskan koneksi ini, lalu hubungkan lagi dengan Server
                  Key produksi dari dashboard {meta.name} dan pilih environment Production.
                </p>
              </AlertDescription>
            </Alert>
          ) : null}
          {connection && chargeFailing && !sandboxBlocked ? (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle>Pembayaran sedang gagal. Pelanggan tidak bisa menyelesaikan booking</AlertTitle>
              <AlertDescription>
                <p>
                  Setiap percobaan DP QRIS lewat {meta.name} ditolak gateway. Pelanggan Anda tidak
                  bisa menyelesaikan booking baru sampai ini diperbaiki.
                </p>
                <p>
                  Pesan dari {meta.name}: &ldquo;{connection.last_charge_error}&rdquo;
                </p>
                <p>Terakhir gagal: {formatDateTime(connection.last_charge_error_at!)}</p>
                {connection.environment === "SANDBOX" ? (
                  <p>
                    Koneksi ini memakai environment Sandbox {meta.name}, environment untuk uji
                    coba. Selama masih di Sandbox, pesanan pelanggan sungguhan tidak akan pernah
                    menghasilkan pembayaran sungguhan, terlepas dari masalah di atas sudah
                    diperbaiki atau belum.
                  </p>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}
          {connection ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Jalur koneksi</span>
                <span className="font-medium">{CONNECTION_MODE_LABEL[connection.connection_mode]}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Environment</span>
                <Badge variant={connection.environment === "PRODUCTION" ? "default" : "outline"}>
                  {ENVIRONMENT_LABEL[connection.environment]}
                </Badge>
              </div>
              {maskedCredential ? (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Server Key / token</span>
                  <span className="font-mono">{maskedCredential}</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Terhubung sejak</span>
                <span>{formatDateTime(connection.connected_at)}</span>
              </div>
            </>
          ) : (
            <p className="text-muted-foreground">
              Belum ada akun {meta.name} yang terhubung. DP pelanggan akan langsung masuk ke
              akun ini, tidak pernah ditahan Marky.
            </p>
          )}
          <div className="mt-2 flex flex-col gap-1.5 border-t pt-3">
            <span className="text-muted-foreground">URL notifikasi pembayaran</span>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1.5 text-xs">
                {webhookUrl}
              </code>
              <Button variant="outline" size="icon" onClick={copyWebhookUrl}>
                <Copy aria-hidden="true" />
                <span className="sr-only">Salin URL notifikasi {meta.name}</span>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {provider === "XENDIT"
                ? "Wajib: tempel URL ini di dashboard Xendit, menu Settings lalu Webhooks, pada baris QR code, dan juga pada baris Invoices paid bila Anda memakai bayar online pesanan meja. Tanpa ini pembayaran tidak tercatat lunas dan otomatis dibatalkan."
                : "Marky mengirim URL ini otomatis di setiap transaksi QRIS. Tempel juga di dashboard Midtrans pada kolom Payment Notification URL; ini wajib bila Anda memakai bayar online pesanan meja."}
            </p>
          </div>
        </CardContent>

        <CardFooter className="flex flex-wrap gap-2">
          {isActive ? (
            <Button variant="outline" onClick={() => setDisconnectOpen(true)}>
              <Unlink /> Putuskan koneksi
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => setManualKeyOpen(true)}>
                <KeyRound /> Server Key manual
              </Button>
              {oauthAvailable ? (
                <Button variant="secondary" asChild>
                  <a href={`/api/payments/${provider.toLowerCase()}/connect`}>
                    <Link2 /> Hubungkan via OAuth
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
            <DialogTitle>Putuskan koneksi {meta.name}?</DialogTitle>
            <DialogDescription>
              Halaman booking Anda tidak akan bisa menerima DP QRIS lewat {meta.name} lagi
              sampai Anda menghubungkannya ulang. Kredensial yang tersimpan akan dihapus.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDisconnectOpen(false)}
              disabled={disconnectPending}
            >
              Batal
            </Button>
            <Button variant="destructive" onClick={handleDisconnect} disabled={disconnectPending}>
              {disconnectPending ? <Spinner /> : null}
              Putuskan koneksi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
