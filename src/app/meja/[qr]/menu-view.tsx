"use client";

/* eslint-disable @next/next/no-img-element -- gambar sudah dikompres saat diunggah. */
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { formatRupiah } from "@/lib/format";
import { publicMediaUrl } from "@/lib/media/url";
import { tableOrderBody, type TableOrderPayload } from "@/lib/orders/client-request";
import type { TableMenu } from "@/lib/orders/guest";
import { orderTotals, taxLabel } from "@/lib/orders/totals";
import { ROUTES } from "@/lib/routes";
import type { OrderPaymentMethod } from "@/types/database";

type Line = { qty: number; note: string };

const MAX_QTY = 50;
const MAX_LINES = 30;

function Stepper({ name, qty, onChange }: { name: string; qty: number; onChange: (qty: number) => void }) {
  const t = useTranslations("table.menu");
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        className="size-11"
        aria-label={t("decrease", { name })}
        onClick={() => onChange(qty - 1)}
      >
        −
      </Button>
      <span className="w-6 text-center tabular-nums" aria-live="polite">
        {qty}
      </span>
      <Button
        type="button"
        variant="outline"
        className="size-11"
        aria-label={t("increase", { name })}
        disabled={qty >= MAX_QTY}
        onClick={() => onChange(qty + 1)}
      >
        +
      </Button>
    </div>
  );
}

export function MenuView({ qrToken, menu }: { qrToken: string; menu: Omit<TableMenu, "theme" | "isDemo"> }) {
  const t = useTranslations("table.menu");
  const ts = useTranslations("table.summary");
  const pageLocale = useLocale() === "en" ? "en" : "id";
  const router = useRouter();
  const [cart, setCart] = useState<Record<string, Line>>({});
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<OrderPaymentMethod>(menu.cashier ? "CASHIER" : "ONLINE");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [checkout, setCheckout] = useState(false);
  // Kunci yang sama dipakai ulang bila pengiriman diulang tanpa perubahan,
  // sehingga ketukan ganda atau jaringan putus tidak membuat dua pesanan.
  const attempt = useRef<{ body: string; key: string } | null>(null);

  // Menu yang habis setelah masuk keranjang otomatis keluar dari hitungan.
  const lines = menu.items.flatMap((item) =>
    item.is_available && cart[item.id] ? [{ item, ...cart[item.id] }] : [],
  );
  const subtotal = lines.reduce((sum, l) => sum + l.item.price * l.qty, 0);
  const { tax, total } = orderTotals(subtotal, menu.tax);
  const count = lines.reduce((sum, l) => sum + l.qty, 0);

  function setLine(id: string, patch: Partial<Line>) {
    setError(null);
    setCart((current) => {
      const line = { ...(current[id] ?? { qty: 0, note: "" }), ...patch };
      const next = { ...current, [id]: line };
      if (line.qty <= 0) delete next[id];
      if (Object.keys(next).length > MAX_LINES) return current;
      return next;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(t("nameRequired"));
      return;
    }
    const payload: TableOrderPayload = {
      items: lines.map((l) => ({ id: l.item.id, qty: l.qty, note: l.note })),
      customerName: name,
      note,
      method,
      expectedTotal: total,
      // Bahasa halaman: API memakainya untuk pesan dan notifikasi ke tamu.
      locale: pageLocale,
    };
    const body = JSON.stringify(payload);
    if (attempt.current?.body !== body) attempt.current = { body, key: crypto.randomUUID() };

    setSending(true);
    setError(null);
    try {
      const response = await fetch(ROUTES.tableOrderApi(qrToken), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: tableOrderBody(payload, attempt.current.key),
      });
      const result = (await response.json()) as { token?: string; error?: string; message?: string };
      if (!response.ok || !result.token) {
        setError(result.message ?? t("sendFailed"));
        // Harga, pajak, atau ketersediaan berubah: ambil menu terbaru.
        if (result.error === "BK091" || result.error === "BK095" || result.error === "BK094") router.refresh();
        setSending(false);
        return;
      }
      if (method === "ONLINE") {
        const pay = await fetch(ROUTES.tableOrderStatusApi(result.token), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "pay" }),
        }).then((r) => r.json() as Promise<{ url?: string }>, () => ({ url: undefined }));
        if (pay.url) {
          window.location.assign(pay.url);
          return;
        }
        // Halaman status punya tombol "Bayar sekarang" untuk mencoba lagi.
      }
      router.push(ROUTES.tableOrderStatus(result.token));
    } catch {
      setError(t("offline"));
      setSending(false);
    }
  }

  if (menu.items.length === 0) return <p className="text-center text-sm">{t("empty")}</p>;

  const totals = (
    <dl className="flex flex-col gap-1 text-sm">
      <div className="flex justify-between">
        <dt>{ts("subtotal")}</dt>
        <dd>{formatRupiah(subtotal)}</dd>
      </div>
      {menu.tax ? (
        <div className="flex justify-between">
          <dt>{taxLabel(menu.tax.name, menu.tax.rate, menu.tax.inclusive, pageLocale, ts("including"))}</dt>
          <dd>{formatRupiah(tax)}</dd>
        </div>
      ) : null}
      <div className="flex justify-between text-base font-semibold">
        <dt>{ts("total")}</dt>
        <dd>{formatRupiah(total)}</dd>
      </div>
    </dl>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      {!menu.open ? (
        <p role="status" className="border-border bg-card rounded-[var(--radius)] border p-4 text-center text-sm">
          {t("closed")}
        </p>
      ) : null}

      {!checkout
        ? menu.categories.map((category) => {
            const items = menu.items.filter((i) => i.category_id === category.id);
            if (items.length === 0) return null;
            return (
              <section key={category.id} className="flex flex-col gap-3">
                <h2 className="text-lg font-semibold">{category.name}</h2>
                {items.map((item) => (
                  <article
                    key={item.id}
                    className="border-border bg-card flex flex-col gap-2 rounded-[var(--radius)] border p-3"
                  >
                    <div className="flex gap-3">
                      {item.photo_path ? (
                        <img
                          src={publicMediaUrl(item.photo_path)}
                          alt=""
                          loading="lazy"
                          className="size-20 rounded-[var(--radius)] object-cover"
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <h3 className="font-medium">{item.name}</h3>
                        {item.description ? (
                          <p className="text-muted-foreground text-sm">{item.description}</p>
                        ) : null}
                        <p className="text-sm font-medium">{formatRupiah(item.price)}</p>
                      </div>
                    </div>
                    {!item.is_available ? (
                      <p className="text-muted-foreground text-sm">{t("soldOut")}</p>
                    ) : menu.open ? (
                      <div className="flex justify-end">
                        {cart[item.id] ? (
                          <Stepper name={item.name} qty={cart[item.id].qty} onChange={(qty) => setLine(item.id, { qty })} />
                        ) : (
                          <Button type="button" className="h-11" onClick={() => setLine(item.id, { qty: 1 })}>
                            {t("add")}
                          </Button>
                        )}
                      </div>
                    ) : null}
                  </article>
                ))}
              </section>
            );
          })
        : null}

      {checkout && lines.length > 0 ? (
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">{t("yourOrder")}</h2>
          {lines.map((l) => (
            <div key={l.item.id} className="border-border bg-card flex flex-col gap-2 rounded-[var(--radius)] border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{l.item.name}</span>
                <Stepper name={l.item.name} qty={l.qty} onChange={(qty) => setLine(l.item.id, { qty })} />
              </div>
              <Input
                aria-label={t("noteFor", { name: l.item.name })}
                placeholder={t("notePlaceholder")}
                maxLength={120}
                value={l.note}
                onChange={(e) => setLine(l.item.id, { note: e.target.value })}
              />
            </div>
          ))}
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("yourName")}
            <Input className="h-11" maxLength={60} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("orderNote")}
            <Textarea maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <fieldset className="flex flex-col">
            <legend className="text-sm font-medium">{t("payHow")}</legend>
            {(
              [
                ["CASHIER", t("payCashier"), menu.cashier],
                ["ONLINE", t("payOnline"), menu.online],
              ] as const
            )
              .filter(([, , available]) => available)
              .map(([value, label]) => (
                <label key={value} className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="method"
                    className="size-4"
                    checked={method === value}
                    onChange={() => setMethod(value)}
                  />
                  {label}
                </label>
              ))}
          </fieldset>
          {totals}
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="border-border bg-card rounded-[var(--radius)] border p-3 text-sm font-medium">
          {error}
        </p>
      ) : null}

      {menu.open && lines.length > 0 ? (
        <div className="bg-background border-border fixed inset-x-0 bottom-0 z-20 border-t p-4">
          <div className="mx-auto flex max-w-[440px] gap-2">
            {checkout ? (
              <>
                <Button type="button" variant="outline" className="h-12" onClick={() => setCheckout(false)}>
                  {t("backToMenu")}
                </Button>
                <Button key="send" type="submit" className="h-12 flex-1" disabled={sending}>
                  {sending ? <Spinner /> : null}
                  {t("send", { total: formatRupiah(total) })}
                </Button>
              </>
            ) : (
              // key berbeda: tanpa itu ketukan ini bisa ikut mengirim form.
              <Button key="open" type="button" className="h-12 flex-1" onClick={() => setCheckout(true)}>
                {t("viewOrder", { count, total: formatRupiah(total) })}
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </form>
  );
}
