"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatRupiah, formatTime } from "@/lib/format";
import type { OrderWithDetails } from "@/lib/orders/load";
import { CASHIER_CHANNELS, isAwaitingPayment, nextStatus } from "@/lib/orders/status";
import { ROUTES } from "@/lib/routes";
import type { CashierChannel } from "@/types/database";

import { markOrderPaid, setOrderStatus } from "./actions";
import { useAction } from "./use-action";

const REFRESH_MS = 5000;

function beep(context: AudioContext) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = 880;
  gain.gain.value = 0.2;
  oscillator.connect(gain).connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.25);
}

function OrderCard({ order }: { order: OrderWithDetails }) {
  const t = useTranslations("tableOrders.board");
  const locale = useLocale();
  const { pending, run } = useAction();
  const [channel, setChannel] = useState<CashierChannel>("TUNAI");
  const paid = order.payment_state === "PAID";
  const next = nextStatus(order);
  const open = order.status !== "COMPLETED" && order.status !== "CANCELLED";
  const taxText = (name: string, rate: number | string, inclusive: boolean) => {
    const label = `${name} ${Number(rate).toLocaleString(locale)}%`;
    return inclusive ? t("taxInclusive", { label }) : label;
  };
  const refund = order.hasDuplicate || (order.status === "CANCELLED" && paid);

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">
            {order.table_label} · {order.code}
          </p>
          <Badge variant={paid ? "default" : "outline"}>{paid ? t("paid") : t("unpaid")}</Badge>
        </div>
        <p className="text-muted-foreground text-sm">
          {order.customer_name} · {formatTime(order.created_at)} ·{" "}
          {order.payment_method === "ONLINE" ? t("payOnline") : t("payCashier")}
          {open ? "" : ` · ${t(`status.${order.status}`)}`}
        </p>
        <ul className="text-sm">
          {order.items.map((item) => (
            <li key={item.id}>
              <span className="tabular-nums">{item.qty}×</span> {item.name}
              {item.note ? <span className="text-muted-foreground"> ({item.note})</span> : null}
            </li>
          ))}
        </ul>
        {order.note ? <p className="bg-muted rounded-md p-2 text-sm">{order.note}</p> : null}
        <p className="text-sm font-medium">
          {formatRupiah(order.total)}
          {order.tax_name && order.tax_rate !== null ? (
            <span className="text-muted-foreground font-normal">
              {" "}
              · {taxText(order.tax_name, order.tax_rate, order.tax_inclusive)}: {formatRupiah(order.tax_amount)}
            </span>
          ) : null}
        </p>
        {refund ? (
          <p role="alert" className="text-destructive text-sm font-medium">
            {t("refundNeeded")}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {open && next ? (
            <Button disabled={pending} onClick={() => run(() => setOrderStatus(order.id, next))}>
              {t(`nextAction.${next as "PREPARING" | "READY" | "COMPLETED"}`)}
            </Button>
          ) : null}
          {!paid && order.status !== "CANCELLED" ? (
            <div className="flex flex-wrap gap-2">
              <select
                aria-label={t("channelLabel")}
                className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                value={channel}
                onChange={(e) => setChannel(e.target.value as CashierChannel)}
              >
                {CASHIER_CHANNELS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {t(`channel.${c.value}`)}
                  </option>
                ))}
              </select>
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(t("confirmMarkPaid", { code: order.code, amount: formatRupiah(order.total) }))) {
                    run(() => markOrderPaid(order.id, channel), t("markedPaid"));
                  }
                }}
              >
                {t("markPaid")}
              </Button>
            </div>
          ) : null}
          {order.invoiceId ? (
            <Button asChild variant="ghost">
              <Link href={`${ROUTES.tableOrders}/invoice/${order.invoiceId}`}>{t("invoice")}</Link>
            </Button>
          ) : null}
          {open ? (
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => {
                const warning = paid ? t("cancelWarning") : "";
                if (window.confirm(t("confirmCancel", { code: order.code, warning }))) {
                  run(() => setOrderStatus(order.id, "CANCELLED"), t("cancelled"));
                }
              }}
            >
              {t("cancel")}
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

const COLUMNS = ["PLACED", "PREPARING", "READY"] as const;

export function OrderBoard({ open, history }: { open: OrderWithDetails[]; history: OrderWithDetails[] }) {
  const t = useTranslations("tableOrders.board");
  const router = useRouter();
  const audio = useRef<AudioContext | null>(null);
  const [sound, setSound] = useState(false);
  // Pesanan yang sudah masuk antrean; yang baru muncul sesudahnya berbunyi.
  const queue = open.filter((o) => !isAwaitingPayment(o));
  const known = useRef(new Set(queue.map((o) => o.id)));
  const queueKey = queue.map((o) => o.id).join();

  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [router]);

  useEffect(() => {
    const ids = queueKey ? queueKey.split(",") : [];
    const fresh = ids.some((id) => !known.current.has(id));
    for (const id of ids) known.current.add(id);
    if (fresh && audio.current) beep(audio.current);
  }, [queueKey]);

  const waiting = open.filter(isAwaitingPayment);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button
          variant="outline"
          aria-pressed={sound}
          onClick={() => {
            if (sound) {
              void audio.current?.close();
              audio.current = null;
            } else {
              audio.current = new AudioContext();
              beep(audio.current);
            }
            setSound(!sound);
          }}
        >
          {sound ? t("soundOn") : t("soundOff")}
        </Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {COLUMNS.map((column) => {
          const list = queue.filter((o) => o.status === column);
          return (
            <section key={column} aria-label={t(`columns.${column}`)} className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold">
                {t(`columns.${column}`)} <span className="text-muted-foreground tabular-nums">{list.length}</span>
              </h2>
              {list.length === 0 ? <p className="text-muted-foreground text-sm">{t("noOrders")}</p> : null}
              {list.map((o) => (
                <OrderCard key={o.id} order={o} />
              ))}
            </section>
          );
        })}
      </div>
      {waiting.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{t("waiting", { count: waiting.length })}</h2>
          <div className="grid gap-3 lg:grid-cols-3">
            {waiting.map((o) => (
              <OrderCard key={o.id} order={o} />
            ))}
          </div>
        </section>
      ) : null}
      {history.length > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer text-sm font-semibold">
            {t("history", { count: history.length })}
          </summary>
          <div className="grid gap-3 pt-3 lg:grid-cols-3">
            {history.map((o) => (
              <OrderCard key={o.id} order={o} />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
