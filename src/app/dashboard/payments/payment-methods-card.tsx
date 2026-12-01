"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { formatRupiah } from "@/lib/format";
import {
  METHOD_INFO,
  PAYMENT_METHODS,
  PROVIDER_METHODS,
  type MethodGroup,
  type PaymentMethod,
} from "@/lib/payments/methods";
import type { PaymentProvider } from "@/types/database";

import { savePaymentMethods } from "./actions";
import { PROVIDER_META } from "./payment-state";

const GROUP_TITLE: Record<MethodGroup, string> = {
  QRIS: "QRIS",
  VA: "Transfer virtual account",
  EWALLET: "Dompet digital",
  HOSTED: "Dibayar di halaman gateway",
};
const GROUPS: MethodGroup[] = ["QRIS", "VA", "EWALLET", "HOSTED"];

export type MethodLimitRow = { method: string; min_amount: number; max_amount: number };

export function PaymentMethodsCard({
  provider,
  initialMethods,
  initialDefault,
  unavailable,
  limits,
}: {
  /** Gateway yang dipakai untuk booking baru; null bila belum ada koneksi ACTIVE. */
  provider: PaymentProvider | null;
  initialMethods: string[];
  initialDefault: string | null;
  unavailable: string[];
  /** Batas nominal provider aktif, dari payment_method_limits (dimuat server). */
  limits: MethodLimitRow[];
}) {
  const [enabled, setEnabled] = useState<Set<string>>(
    // Metode bertanda gateway mulai mati; menyalakannya = nyalakan ulang eksplisit.
    new Set(initialMethods.filter((m) => !unavailable.includes(m))),
  );
  const [reenabled, setReenabled] = useState<Set<string>>(new Set());
  const [defaultMethod, setDefaultMethod] = useState<string | null>(initialDefault);
  const [pending, startTransition] = useTransition();

  if (!provider) {
    return (
      <Card data-tour="payment-methods">
        <CardHeader>
          <CardTitle>Metode pembayaran</CardTitle>
          <CardDescription>
            Hubungkan Midtrans atau Xendit di atas dulu. Setelah itu Anda bisa memilih metode yang
            bisa dipakai pelanggan.
          </CardDescription>
          <Button asChild variant="outline" className="mt-2 w-fit">
            <a href="#payment-providers">Hubungkan gateway</a>
          </Button>
        </CardHeader>
      </Card>
    );
  }

  const gateway = PROVIDER_META[provider].name;
  const supported = PROVIDER_METHODS[provider] as readonly string[];
  const active = PAYMENT_METHODS.filter((m) => enabled.has(m) && supported.includes(m));
  // Metode utama yang dimatikan otomatis kembali ke "Tanpa metode utama".
  const effectiveDefault =
    defaultMethod && active.includes(defaultMethod as PaymentMethod) ? defaultMethod : null;
  const ordered = effectiveDefault
    ? [effectiveDefault as PaymentMethod, ...active.filter((m) => m !== effectiveDefault)]
    : active;
  const preview = ordered.map((m) => METHOD_INFO[m].label).join(", ");

  function toggle(method: string, on: boolean) {
    if (unavailable.includes(method)) {
      setReenabled((prev) => {
        const next = new Set(prev);
        if (on) next.add(method);
        else next.delete(method);
        return next;
      });
    }
    setEnabled((prev) => {
      const next = new Set(prev);
      if (on) next.add(method);
      else next.delete(method);
      return next;
    });
  }

  function save() {
    startTransition(async () => {
      const result = await savePaymentMethods({ methods: active, defaultMethod: effectiveDefault,
        reenabled: active.filter((m) => reenabled.has(m)),
      });
      if (result.ok) toast.success("Metode pembayaran disimpan.");
      else toast.error(result.message ?? "Gagal menyimpan. Coba lagi.");
    });
  }

  return (
    <Card data-tour="payment-methods">
      <CardHeader>
        <CardTitle>Metode yang bisa dipilih pelanggan</CardTitle>
        <CardDescription>
          Matikan metode yang tidak ingin Anda terima. Biaya tiap transaksi dipotong gateway sesuai
          kontrak Anda. Gateway terhubung: {gateway}.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {GROUPS.map((group) => (
          <section key={group} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{GROUP_TITLE[group]}</h3>
            <ul className="divide-y rounded-lg border">
              {PAYMENT_METHODS.filter((m) => METHOD_INFO[m].group === group).map((m) => {
                const info = METHOD_INFO[m];
                const unsupported = !supported.includes(m);
                const flagged = !unsupported && unavailable.includes(m);
                const limit = limits.find((l) => l.method === m);
                const note = unsupported
                  ? `Tidak tersedia di ${gateway}`
                  : flagged
                    ? "Belum aktif di akun gateway Anda. Aktifkan di dashboard gateway lalu nyalakan lagi."
                    : limit
                      ? `${formatRupiah(limit.min_amount)} sampai ${formatRupiah(limit.max_amount)}`
                      : null;
                return (
                  <li key={m} className="flex items-center justify-between gap-4 p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{info.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {info.inline ? "Dibayar di halaman Marky" : "Dibayar di halaman gateway"}
                        {note ? `. ${note}` : ""}
                      </p>
                    </div>
                    <Switch
                      aria-label={info.label}
                      checked={!unsupported && enabled.has(m)}
                      disabled={unsupported || pending}
                      onCheckedChange={(on) => toggle(m, on)}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        <div className="flex flex-col gap-2">
          <label htmlFor="default-method" className="text-sm font-medium">
            Metode utama
          </label>
          <p className="text-xs text-muted-foreground">
            Bila diisi, pelanggan langsung melihat metode ini dan tetap bisa memilih yang lain.
          </p>
          <select
            id="default-method"
            className="h-9 rounded-lg border bg-background px-3 text-sm"
            value={effectiveDefault ?? ""}
            disabled={pending}
            onChange={(e) => setDefaultMethod(e.target.value || null)}
          >
            <option value="">Tanpa metode utama</option>
            {active.map((m) => (
              <option key={m} value={m}>
                {METHOD_INFO[m].label}
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-lg bg-muted p-3 text-sm">
          <p className="text-xs text-muted-foreground">Yang dilihat pelanggan</p>
          <p>{preview || "Belum ada metode aktif"}</p>
        </div>
      </CardContent>
      <CardFooter className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {active.length === 0
            ? "Nyalakan minimal satu metode supaya pelanggan bisa membayar."
            : `${active.length} metode aktif`}
        </p>
        <Button onClick={save} disabled={pending || active.length === 0}>
          {pending ? <Spinner /> : null}
          Simpan
        </Button>
      </CardFooter>
    </Card>
  );
}
