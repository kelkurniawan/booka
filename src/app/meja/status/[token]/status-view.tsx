"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { OrderSummary } from "@/components/orders/order-summary";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { OrderWithDetails } from "@/lib/orders/load";
import { ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

const REFRESH_MS = 7000;
const STEPS = ["PLACED", "PREPARING", "READY"] as const;

export function StatusView({
  token,
  order,
  canPayCashier,
  canPayOnline,
  menuQr,
}: {
  token: string;
  order: OrderWithDetails;
  canPayCashier: boolean;
  canPayOnline: boolean;
  menuQr: string | null;
}) {
  const t = useTranslations("table.status");
  const ts = useTranslations("table.summary");
  const locale = useLocale() === "en" ? "en" : "id";
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paid = order.payment_state === "PAID";
  const cancelled = order.status === "CANCELLED";
  const final = cancelled || order.status === "COMPLETED";
  const reached = order.status === "COMPLETED" ? STEPS.length - 1 : STEPS.indexOf(order.status as (typeof STEPS)[number]);

  useEffect(() => {
    if (final) return;
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [final, router]);

  async function act(action: "cancel" | "cashier" | "pay") {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(ROUTES.tableOrderStatusApi(token), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const result = (await response.json()) as { url?: string; message?: string };
      if (!response.ok) setError(result.message ?? t("actionFailed"));
      else if (result.url) {
        window.location.assign(result.url);
        return;
      }
      router.refresh();
    } catch {
      setError(t("offline"));
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="border-border bg-card rounded-[var(--radius)] border p-4" aria-live="polite">
        {cancelled ? (
          <p className="text-center font-semibold">
            {order.cancel_reason === "PAYMENT_EXPIRED" ? t("cancelledExpired") : t("cancelled")}
          </p>
        ) : (
          <>
            <ol className="grid grid-cols-3 gap-2 text-center text-sm">
              {STEPS.map((step, index) => (
                <li
                  key={step}
                  aria-current={order.status === step ? "step" : undefined}
                  className={cn("flex flex-col items-center gap-2", index > reached && "text-muted-foreground")}
                >
                  <span className={cn("h-2 w-full rounded-full", index <= reached ? "bg-primary" : "bg-border")} />
                  {t(`steps.${step}`)}
                </li>
              ))}
            </ol>
            <p className="mt-3 text-center font-semibold">
              {order.status === "READY"
                ? t("ready")
                : order.status === "COMPLETED"
                  ? t("completed")
                  : order.status === "PREPARING"
                    ? t("preparing")
                    : !paid && order.payment_method === "ONLINE"
                      ? t("awaitingPayment")
                      : t("received")}
            </p>
          </>
        )}
      </section>

      <OrderSummary
        order={order}
        locale={locale}
        labels={{ subtotal: ts("subtotal"), total: ts("total"), including: ts("including") }}
      />

      <p className="text-center font-semibold">{paid ? t("paid") : t("unpaid")}</p>

      {order.hasDuplicate || (cancelled && paid) ? (
        <p role="alert" className="border-border bg-card rounded-[var(--radius)] border p-3 text-sm font-medium">
          {t("refund")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-center text-sm font-medium">
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        {!paid && !final && canPayOnline ? (
          <Button className="h-12" disabled={busy} onClick={() => act("pay")}>
            {busy ? <Spinner /> : null}
            {order.payment_method === "ONLINE" ? t("payNow") : t("payOnline")}
          </Button>
        ) : null}
        {!paid && !final && order.payment_method === "ONLINE" && canPayCashier ? (
          <Button variant="outline" className="h-12" disabled={busy} onClick={() => act("cashier")}>
            {t("payCashierInstead")}
          </Button>
        ) : null}
        {!paid && !final && order.payment_method === "CASHIER" ? (
          <p className="text-center text-sm">
            {canPayOnline ? t("cashierOr", { code: order.code }) : t("cashierOnly", { code: order.code })}
          </p>
        ) : null}
        {order.invoiceId ? (
          <Button asChild variant="outline" className="h-12">
            <Link href={ROUTES.tableOrderInvoice(token)}>{t("viewInvoice")}</Link>
          </Button>
        ) : null}
        {menuQr ? (
          <Button asChild variant="ghost" className="h-12">
            <Link href={ROUTES.tableMenu(menuQr)}>{t("orderAgain")}</Link>
          </Button>
        ) : null}
        {order.status === "PLACED" && !paid ? (
          <Button
            variant="ghost"
            className="h-12"
            disabled={busy}
            onClick={() => window.confirm(t("confirmCancel")) && act("cancel")}
          >
            {t("cancel")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
