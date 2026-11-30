"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatRupiah, formatTime } from "@/lib/format";
import type { OrderWithDetails } from "@/lib/orders/load";
import { CASHIER_CHANNELS, isAwaitingPayment, NEXT_ACTION_LABEL, nextStatus, STATUS_LABEL } from "@/lib/orders/status";
import { taxLabel } from "@/lib/orders/totals";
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
  const { pending, run } = useAction();
  const [channel, setChannel] = useState<CashierChannel>("TUNAI");
  const paid = order.payment_state === "PAID";
  const next = nextStatus(order);
  const open = order.status !== "COMPLETED" && order.status !== "CANCELLED";
  const refund = order.hasDuplicate || (order.status === "CANCELLED" && paid);

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">
            {order.table_label} · {order.code}
          </p>
          <Badge variant={paid ? "default" : "outline"}>{paid ? "Lunas" : "Belum dibayar"}</Badge>
        </div>
        <p className="text-muted-foreground text-sm">
          {order.customer_name} · {formatTime(order.created_at)} ·{" "}
          {order.payment_method === "ONLINE" ? "Bayar online" : "Bayar di kasir"}
          {open ? "" : ` · ${STATUS_LABEL[order.status]}`}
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
              · {taxLabel(order.tax_name, order.tax_rate, order.tax_inclusive)}: {formatRupiah(order.tax_amount)}
            </span>
          ) : null}
        </p>
        {refund ? (
          <p role="alert" className="text-destructive text-sm font-medium">
            Perlu pengembalian dana. Kembalikan uang tamu secara manual.
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {open && next ? (
            <Button disabled={pending} onClick={() => run(() => setOrderStatus(order.id, next))}>
              {NEXT_ACTION_LABEL[next]}
            </Button>
          ) : null}
          {!paid && order.status !== "CANCELLED" ? (
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="Metode bayar di kasir"
                className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                value={channel}
                onChange={(e) => setChannel(e.target.value as CashierChannel)}
              >
                {CASHIER_CHANNELS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(`Tandai ${order.code} lunas, ${formatRupiah(order.total)}?`)) {
                    run(() => markOrderPaid(order.id, channel), "Pesanan lunas");
                  }
                }}
              >
                Tandai lunas
              </Button>
            </div>
          ) : null}
          {order.invoiceId ? (
            <Button asChild variant="ghost">
              <Link href={`${ROUTES.tableOrders}/invoice/${order.invoiceId}`}>Invoice</Link>
            </Button>
          ) : null}
          {open ? (
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => {
                const warning = paid ? " Pesanan sudah lunas: kembalikan uang secara manual." : "";
                if (window.confirm(`Batalkan pesanan ${order.code}?${warning}`)) {
                  run(() => setOrderStatus(order.id, "CANCELLED"), "Pesanan dibatalkan");
                }
              }}
            >
              Batalkan
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

const COLUMNS = [
  { status: "PLACED", title: "Baru" },
  { status: "PREPARING", title: "Diproses" },
  { status: "READY", title: "Siap" },
] as const;

export function OrderBoard({ open, history }: { open: OrderWithDetails[]; history: OrderWithDetails[] }) {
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
          {sound ? "Bunyi aktif" : "Aktifkan bunyi pesanan baru"}
        </Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {COLUMNS.map((column) => {
          const list = queue.filter((o) => o.status === column.status);
          return (
            <section key={column.status} aria-label={column.title} className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold">
                {column.title} <span className="text-muted-foreground tabular-nums">{list.length}</span>
              </h2>
              {list.length === 0 ? <p className="text-muted-foreground text-sm">Tidak ada pesanan.</p> : null}
              {list.map((o) => (
                <OrderCard key={o.id} order={o} />
              ))}
            </section>
          );
        })}
      </div>
      {waiting.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">Menunggu pembayaran online ({waiting.length})</h2>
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
            Riwayat terbaru ({history.length})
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
