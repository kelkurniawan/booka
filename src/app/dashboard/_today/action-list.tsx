"use client";

import { useEffect, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  buildBookingsHref,
  DEFAULT_PAGE_SIZE,
  type BookingListItem,
} from "@/app/dashboard/bookings/booking-state";
import { refundText } from "@/app/dashboard/bookings/booking-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { actionKind, tabParam, unpaidReminderLink } from "@/lib/booking/dashboard";
import { formatDateTime, formatRupiah, formatTime } from "@/lib/format";
import { ROUTES } from "@/lib/routes";

type ActionResult = { ok: boolean; message?: string };

const ACTION_HREF = `${ROUTES.bookings}?tab=${tabParam("ACTION")}`;

export function ActionList({
  items,
  refunds = [],
  total,
  pastUnmarked,
  onDecide,
}: {
  items: BookingListItem[];
  /** Pembayaran terlambat atau ganda yang harus dikembalikan merchant. */
  refunds?: BookingListItem[];
  total: number;
  pastUnmarked: number;
  onDecide: (id: string, approve: boolean) => Promise<ActionResult>;
}) {
  const t = useTranslations("today.actionList");
  const empty = items.length === 0 && refunds.length === 0 && pastUnmarked === 0;
  return (
    <section aria-labelledby="today-action" className="rounded-xl border">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <h2 id="today-action" className="text-base font-semibold">
          {t("title")} <span className="text-muted-foreground font-normal">{total}</span>
        </h2>
        <Link href={ACTION_HREF} className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">
          {t("viewAll")}
        </Link>
      </header>
      {empty ? (
        <p className="text-muted-foreground px-4 py-6 text-sm">{t("empty")}</p>
      ) : (
        <ul className="divide-y">
          {refunds.map((b) => (
            <RefundRow key={b.id} booking={b} />
          ))}
          {items.map((b) => (
            <ActionRow key={b.id} booking={b} onDecide={onDecide} />
          ))}
          {pastUnmarked > 0 ? (
            <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium">{t("pastUnmarked", { count: pastUnmarked })}</p>
                <p className="text-muted-foreground text-sm">
                  {t("pastUnmarkedHint")}
                </p>
              </div>
              <Button asChild variant="outline" className="h-11 w-full sm:w-auto">
                <Link href={ACTION_HREF}>{t("markNow")}</Link>
              </Button>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}

function RefundRow({ booking: b }: { booking: BookingListItem }) {
  const t = useTranslations("today.actionList");
  const notice = refundText(useTranslations("bookings"), b);
  if (!notice) return null;
  const href = buildBookingsHref({ tab: b.status === "CANCELLED" ? "CANCELLED" : "UPCOMING", q: "", page: 1, size: DEFAULT_PAGE_SIZE, b: b.id });
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-2">
          <Badge variant="destructive">{notice.label}</Badge>
          <p className="truncate font-medium">
            {b.service_name}, {b.customer_name}
          </p>
        </div>
        <p className="text-muted-foreground text-sm">{notice.text}</p>
      </div>
      <Button asChild variant="outline" className="h-11 w-full sm:w-auto">
        <Link href={href}>{t("viewBooking")}</Link>
      </Button>
    </li>
  );
}

function ActionRow({
  booking: b,
  onDecide,
}: {
  booking: BookingListItem;
  onDecide: (id: string, approve: boolean) => Promise<ActionResult>;
}) {
  const t = useTranslations("today.actionList");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirmReject, setConfirmReject] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pressed, setPressed] = useState<"approve" | "reject" | null>(null);
  const kind = actionKind(b);

  // Konfirmasi tolak kedaluwarsa sendiri setelah 5 detik.
  useEffect(() => {
    if (!confirmReject) return;
    const t = setTimeout(() => setConfirmReject(false), 5000);
    return () => clearTimeout(t);
  }, [confirmReject]);

  function decide(approve: boolean) {
    if (!approve && !confirmReject) {
      setConfirmReject(true);
      return;
    }
    setError(null);
    setPressed(approve ? "approve" : "reject");
    start(async () => {
      const result = await onDecide(b.id, approve);
      if (result.ok) router.refresh();
      else setError(result.message ?? tc("errors.saveFailed"));
      setConfirmReject(false);
      setPressed(null);
    });
  }

  return (
    <li className="px-4 py-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            {kind === "REQUEST" ? (
              <Badge variant="outline">{t("kindRequest")}</Badge>
            ) : (
              <Badge variant="secondary">{t("kindUnpaid")}</Badge>
            )}
            <p className="truncate font-medium">
              {b.service_name}, {b.customer_name}
            </p>
          </div>
          <p className="text-muted-foreground text-sm">
            {formatDateTime(b.start_datetime, locale)}
            {kind === "REQUEST" ? t("autoReject", { time: formatTime(b.expires_at) }) : null}
            {kind === "UNPAID"
              ? t("payNow", { amount: formatRupiah(b.amount_due_now), time: formatTime(b.expires_at) })
              : null}
          </p>
        </div>
        {kind === "REQUEST" ? (
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button variant="outline" className="h-11" disabled={pending} onClick={() => decide(false)}>
              {pending && pressed === "reject" ? <Spinner /> : null}
              {confirmReject ? t("confirmReject") : t("reject")}
            </Button>
            {confirmReject && !pending ? (
              <Button variant="ghost" className="h-11" onClick={() => setConfirmReject(false)}>
                {tc("actions.cancel")}
              </Button>
            ) : null}
            <Button className="h-auto min-h-11 whitespace-normal" disabled={pending} onClick={() => decide(true)}>
              {pending && pressed === "approve" ? <Spinner /> : null}
              {b.amount_due_now > 0 ? t("approveAndBill") : t("approve")}
            </Button>
          </div>
        ) : (
          <Button asChild variant="outline" className="h-11 w-full sm:w-auto">
            <a href={unpaidReminderLink(b)} target="_blank" rel="noopener noreferrer">
              {t("remindWhatsapp")}
            </a>
          </Button>
        )}
      </div>
      {error ? (
        <p role="alert" className="text-muted-foreground mt-2 text-sm">
          {error}
        </p>
      ) : null}
    </li>
  );
}
