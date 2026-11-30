"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { OrderSummary } from "@/components/orders/order-summary";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { OrderWithDetails } from "@/lib/orders/load";
import { STATUS_LABEL } from "@/lib/orders/status";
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
      if (!response.ok) setError(result.message ?? "Aksi gagal.");
      else if (result.url) {
        window.location.assign(result.url);
        return;
      }
      router.refresh();
    } catch {
      setError("Koneksi terputus. Coba lagi.");
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="border-border bg-card rounded-[var(--radius)] border p-4" aria-live="polite">
        {cancelled ? (
          <p className="text-center font-semibold">
            {order.cancel_reason === "PAYMENT_EXPIRED"
              ? "Pesanan dibatalkan karena belum dibayar dalam 30 menit."
              : "Pesanan dibatalkan."}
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
                  {STATUS_LABEL[step]}
                </li>
              ))}
            </ol>
            <p className="mt-3 text-center font-semibold">
              {order.status === "READY"
                ? "Pesanan Anda sudah siap."
                : order.status === "COMPLETED"
                  ? "Pesanan selesai. Terima kasih."
                  : order.status === "PREPARING"
                    ? "Pesanan Anda sedang diproses."
                    : !paid && order.payment_method === "ONLINE"
                      ? "Menunggu pembayaran."
                      : "Pesanan diterima, menunggu diproses."}
            </p>
          </>
        )}
      </section>

      <OrderSummary order={order} />

      <p className="text-center font-semibold">{paid ? "Lunas" : "Belum dibayar"}</p>

      {order.hasDuplicate || (cancelled && paid) ? (
        <p role="alert" className="border-border bg-card rounded-[var(--radius)] border p-3 text-sm font-medium">
          Ada pembayaran yang perlu dikembalikan. Tunjukkan halaman ini ke kasir.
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
            {order.payment_method === "ONLINE" ? "Bayar sekarang" : "Bayar online"}
          </Button>
        ) : null}
        {!paid && !final && order.payment_method === "ONLINE" && canPayCashier ? (
          <Button variant="outline" className="h-12" disabled={busy} onClick={() => act("cashier")}>
            Bayar di kasir saja
          </Button>
        ) : null}
        {!paid && !final && order.payment_method === "CASHIER" ? (
          <p className="text-center text-sm">
            {canPayOnline ? "Atau bayar" : "Bayar"} di kasir dengan menyebut kode {order.code}.
          </p>
        ) : null}
        {order.invoiceId ? (
          <Button asChild variant="outline" className="h-12">
            <Link href={ROUTES.tableOrderInvoice(token)}>Lihat invoice</Link>
          </Button>
        ) : null}
        {menuQr ? (
          <Button asChild variant="ghost" className="h-12">
            <Link href={ROUTES.tableMenu(menuQr)}>Pesan lagi</Link>
          </Button>
        ) : null}
        {order.status === "PLACED" && !paid ? (
          <Button
            variant="ghost"
            className="h-12"
            disabled={busy}
            onClick={() => window.confirm("Batalkan pesanan ini?") && act("cancel")}
          >
            Batalkan pesanan
          </Button>
        ) : null}
      </div>
    </div>
  );
}
