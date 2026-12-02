"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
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
import { methodKey, PROVIDER_META } from "./payment-state";

// Kunci katalog `payments.methods.group*` per kelompok metode.
const GROUP_KEY = {
  QRIS: "groupQris",
  VA: "groupVa",
  EWALLET: "groupEwallet",
  HOSTED: "groupHosted",
} as const satisfies Record<MethodGroup, string>;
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
  const t = useTranslations("payments.methods");
  const tc = useTranslations("common");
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
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("needGateway")}</CardDescription>
          <Button asChild variant="outline" className="mt-2 w-fit">
            <a href="#payment-providers">{t("connectGateway")}</a>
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
  // Label metode dibaca dari katalog; METHOD_INFO tetap sumber untuk halaman pelanggan (Indonesia).
  const label = (m: string) => t(methodKey(m) as never);
  const preview = ordered.map(label).join(t("listSeparator"));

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
      if (result.ok) toast.success(t("saved"));
      else toast.error(result.message ?? tc("errors.saveFailed"));
    });
  }

  return (
    <Card data-tour="payment-methods">
      <CardHeader>
        <CardTitle>{t("chooseTitle")}</CardTitle>
        <CardDescription>{t("chooseDescription", { gateway })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {GROUPS.map((group) => (
          <section key={group} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{t(GROUP_KEY[group])}</h3>
            <ul className="divide-y rounded-lg border">
              {PAYMENT_METHODS.filter((m) => METHOD_INFO[m].group === group).map((m) => {
                const info = METHOD_INFO[m];
                const unsupported = !supported.includes(m);
                const flagged = !unsupported && unavailable.includes(m);
                const limit = limits.find((l) => l.method === m);
                const note = unsupported
                  ? t("unsupported", { gateway })
                  : flagged
                    ? t("flagged")
                    : limit
                      ? t("limitRange", { min: formatRupiah(limit.min_amount), max: formatRupiah(limit.max_amount) })
                      : null;
                return (
                  <li key={m} className="flex items-center justify-between gap-4 p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{label(m)}</p>
                      <p className="text-xs text-muted-foreground">
                        {note
                          ? t("noteJoin", { base: info.inline ? t("paidOnMarky") : t("paidOnGateway"), note })
                          : info.inline
                            ? t("paidOnMarky")
                            : t("paidOnGateway")}
                      </p>
                    </div>
                    <Switch
                      aria-label={label(m)}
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
            {t("defaultLabel")}
          </label>
          <p className="text-xs text-muted-foreground">
            {t("defaultHint")}
          </p>
          <select
            id="default-method"
            className="h-9 rounded-lg border bg-background px-3 text-sm"
            value={effectiveDefault ?? ""}
            disabled={pending}
            onChange={(e) => setDefaultMethod(e.target.value || null)}
          >
            <option value="">{t("noDefault")}</option>
            {active.map((m) => (
              <option key={m} value={m}>
                {label(m)}
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-lg bg-muted p-3 text-sm">
          <p className="text-xs text-muted-foreground">{t("previewLabel")}</p>
          <p>{preview || t("previewEmpty")}</p>
        </div>
      </CardContent>
      <CardFooter className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {active.length === 0 ? t("needOne") : t("activeCount", { count: active.length })}
        </p>
        <Button onClick={save} disabled={pending || active.length === 0}>
          {pending ? <Spinner /> : null}
          {tc("actions.save")}
        </Button>
      </CardFooter>
    </Card>
  );
}
