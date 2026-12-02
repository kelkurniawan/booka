"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Check, FileText, MessageCircle } from "lucide-react";

import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { CopyCodeButton } from "@/components/booking/copy-code-button";
import { PaymentBadge } from "@/components/booking/payment-badge";
import { paymentState } from "@/lib/booking/payment-state";
import {
  attendanceWindow,
  rescheduleNoticeLink,
  whatsappLink,
} from "@/lib/booking/dashboard";
import { bookingCode } from "@/lib/booking/customer-manage";
import { jakartaDateISO } from "@/lib/booking/slots";
import type { Locale } from "@/i18n/locales";
import type { ChannelLabel } from "@/lib/analytics/funnel";
import { formatDateTime, formatRupiah, formatSchedule } from "@/lib/format";
import { ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { OnSitePaymentMethod } from "@/types/database";

import { getDisplayStatus, type BookingListItem } from "./booking-state";
import { channelText, paymentBadgeText, refundText } from "./booking-text";
import { BookingTimeline, type TimelineNotification } from "./booking-timeline";
import { SlotField } from "./slot-field";

type ActionResult = { ok: boolean; message?: string; warning?: string };

export type BookingDetailActions = {
  cancel: (id: string) => Promise<ActionResult>;
  decide: (id: string, approve: boolean) => Promise<ActionResult>;
  markPaid: (id: string, method: OnSitePaymentMethod) => Promise<ActionResult>;
  attend: (id: string, attended: boolean) => Promise<ActionResult>;
  reschedule: (id: string, startISO: string, courtId?: string | null) => Promise<ActionResult>;
};

const MAX_RESCHEDULES = 3;
const METHODS: OnSitePaymentMethod[] = ["CASH", "QRIS", "TRANSFER"];
const ACTION_BUTTON = "min-h-11 w-full";

type Reschedule =
  { step: "closed" } | { step: "form" } | { step: "done"; startISO: string };

export function BookingDetailPanel({
  booking,
  nowMs,
  username,
  notifications,
  origin = null,
  actions,
  labels,
  courts = [],
}: {
  booking: BookingListItem;
  /** Instant "sekarang" dari server (lihat getDisplayStatus). */
  nowMs: number;
  username: string;
  /** null = riwayat pesan gagal dimuat. */
  notifications: TimelineNotification[] | null;
  /** Asal booking dari iklan/tautan; null = tak ada atribusi (baris disembunyikan). */
  origin?: { label: ChannelLabel; adLinkName: string | null } | null;
  actions: BookingDetailActions;
  /** Teks tombol khusus (papan L3 lapangan); kosong = teks bawaan. */
  labels?: { markPaid?: string; whatsapp?: string };
  /** Sewa: lapangan aktif yang terkait layanan booking, untuk memilih lapangan tujuan. */
  courts?: { id: string; name: string }[];
}) {
  const t = useTranslations("bookings");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"reject" | "cancel" | "paid" | null>(
    null,
  );
  const [method, setMethod] = useState<OnSitePaymentMethod>("CASH");
  const [reschedule, setReschedule] = useState<Reschedule>({ step: "closed" });
  const todayISO = jakartaDateISO(new Date(nowMs));
  const [dateISO, setDateISO] = useState(() =>
    jakartaDateISO(new Date(booking.start_datetime)),
  );
  const [newStart, setNewStart] = useState<string | null>(null);
  const [targetCourt, setTargetCourt] = useState("");
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, [booking.id]);

  const displayStatus = getDisplayStatus(booking, nowMs);
  const startMs = new Date(booking.start_datetime).getTime();
  const live = booking.status === "PAID" || booking.status === "CONFIRMED";
  const attendanceDone = Boolean(booking.attended_at || booking.no_show_at);
  const { canAttend, canNoShow } = attendanceWindow(
    booking.start_datetime,
    nowMs,
  );
  const onSiteOpen =
    live && booking.amount_due_on_site > 0 && !booking.paid_on_site_at;
  const canDecide = displayStatus === "REQUESTED";
  const canCancel = ["PENDING", "PAID", "CONFIRMED"].includes(booking.status);
  const remaining = Math.max(
    0,
    MAX_RESCHEDULES - booking.merchant_reschedule_count,
  );
  const canReschedule =
    live && !attendanceDone && nowMs < startMs && remaining > 0;
  const amount = booking.amount_due_now + booking.amount_due_on_site;
  const refund = refundText(t, booking);
  const pay = paymentState({
    status: booking.status,
    amountDueNow: booking.amount_due_now,
    amountDueOnSite: booking.amount_due_on_site,
    paidOnSiteAt: booking.paid_on_site_at,
  });

  function run(action: () => Promise<ActionResult>, onOk?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        if (result.warning) toast.warning(result.warning);
        setConfirm(null);
        onOk?.();
        router.refresh();
      } else {
        setError(result.message ?? t("actions.saveFailed"));
      }
    });
  }

  function saveReschedule() {
    if (!newStart) return;
    const picked = newStart;
    run(
      () => actions.reschedule(booking.id, picked, booking.court_id && targetCourt ? targetCourt : null),
      () => setReschedule({ step: "done", startISO: picked }),
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="pr-11">
        <h2
          id="booking-detail-title"
          ref={titleRef}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
        >
          {booking.customer_name}
        </h2>
        <p className="text-muted-foreground text-sm">
          {booking.customer_whatsapp}
        </p>
      </header>

      {refund ? (
        <section aria-label={refund.label} className="border-destructive/40 bg-destructive/5 flex flex-col gap-1 rounded-xl border p-4">
          <Badge variant="destructive" className="w-fit">{refund.label}</Badge>
          <p className="text-sm font-medium text-pretty">{refund.text}</p>
          <p className="text-muted-foreground text-xs text-pretty">
            {t("detail.refundNote")}
          </p>
        </section>
      ) : null}

      <section aria-label={t("detail.code")} className="flex flex-col gap-2 rounded-xl border p-4">
        <p className="text-muted-foreground text-sm">{t("detail.code")}</p>
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-2xl font-semibold tracking-wide">{bookingCode(booking.id)}</p>
          <CopyCodeButton code={bookingCode(booking.id)} copyLabel={t("detail.copy")} copiedLabel={t("detail.copied")} />
        </div>
        <p className="text-muted-foreground text-xs">{t("detail.codeHint")}</p>
      </section>

      <Button asChild variant="outline" className={ACTION_BUTTON}>
        <a
          href={whatsappLink(booking.customer_whatsapp)}
          target="_blank"
          rel="noreferrer"
        >
          <MessageCircle />
          {labels?.whatsapp ?? t("detail.chatWhatsapp")}
        </a>
      </Button>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t("detail.schedule")}</dt>
        <dd>{formatSchedule(booking.start_datetime, booking.end_datetime, locale)}</dd>
        <dt className="text-muted-foreground">{t("detail.service")}</dt>
        <dd>{booking.service_name}</dd>
        {booking.court_name ? (
          <>
            <dt className="text-muted-foreground">{t("detail.court")}</dt>
            <dd>{booking.court_name}</dd>
          </>
        ) : null}
        {booking.staff_name ? (
          <>
            <dt className="text-muted-foreground">{t("detail.staff")}</dt>
            <dd>{booking.staff_name}</dd>
          </>
        ) : null}
        {booking.party_size !== null ? (
          <>
            <dt className="text-muted-foreground">{t("detail.guests")}</dt>
            <dd>{t("table.seat", { count: booking.party_size })}</dd>
          </>
        ) : null}
        {booking.table_label ? (
          <>
            <dt className="text-muted-foreground">{t("detail.table")}</dt>
            <dd>{booking.table_label}</dd>
          </>
        ) : null}
        {booking.customer_note ? (
          <>
            <dt className="text-muted-foreground">{t("detail.note")}</dt>
            <dd className="break-words">{booking.customer_note}</dd>
          </>
        ) : null}
        {origin ? (
          <>
            <dt className="text-muted-foreground">{t("detail.from")}</dt>
            <dd>
              {channelText(t, origin.label)}
              {origin.adLinkName ? ` (${origin.adLinkName})` : ""}
            </dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">{t("detail.created")}</dt>
        <dd>{booking.source === "MANUAL" ? t("detail.sourceManual") : t("detail.sourcePage")}</dd>
      </dl>

      <section
        aria-labelledby="booking-payment-title"
        className="flex flex-col gap-3 rounded-xl border p-4"
      >
        <div>
          <h3
            id="booking-payment-title"
            className="text-muted-foreground text-sm"
          >
            {t("detail.payment")}
          </h3>
          <p className="text-sm">{t(`mode.${booking.payment_mode}`)}</p>
          <p className="text-2xl font-semibold tabular-nums">
            {formatRupiah(amount)}
          </p>
          {booking.amount_due_now > 0 && booking.amount_due_on_site > 0 ? (
            <p className="text-muted-foreground text-sm">
              {t(booking.status === "PAID" || booking.status === "CONFIRMED" ? "detail.dpPaidLine" : "detail.dpUnpaidLine", {
                dp: formatRupiah(booking.amount_due_now),
                rest: formatRupiah(booking.amount_due_on_site),
              })}
            </p>
          ) : null}
          {booking.discount_amount > 0 ? (
            <p className="text-muted-foreground text-sm">
              {t("detail.voucher", { code: booking.voucher_code ?? "" })}{" "}
              <span className="tabular-nums">{"\u2212"}{formatRupiah(booking.discount_amount)}</span>
            </p>
          ) : null}
        </div>

        {pay ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">{t("detail.total")}</dt>
            <dd className="text-right tabular-nums">{formatRupiah(amount)}</dd>
            <dt className="text-muted-foreground">{t("detail.paid")}</dt>
            <dd className="text-right tabular-nums">{formatRupiah(pay.paid)}</dd>
            <dt className="text-muted-foreground">{t("detail.rest")}</dt>
            <dd className="text-right tabular-nums">
              {pay.group === "PERMINTAAN" ? t("detail.awaitingConfirm") : formatRupiah(pay.rest)}
            </dd>
            <dt className="text-muted-foreground">{t("detail.payment")}</dt>
            <dd className="flex justify-end">
              <PaymentBadge group={pay.group} label={paymentBadgeText(t, pay, booking.amount_due_now)} />
            </dd>
          </dl>
        ) : null}

        {booking.paid_on_site_at ? (
          <p
            role="status"
            className="flex items-center gap-2 text-sm font-medium"
          >
            <Check className="size-4" />
            {booking.paid_on_site_method
              ? t("timeline.paidOnSiteWith", { method: t(`method.${booking.paid_on_site_method}`) })
              : t("timeline.paidOnSite")}
          </p>
        ) : null}

        {onSiteOpen ? (
          confirm === "paid" ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm">
                {t("detail.confirmPaid", {
                  amount: formatRupiah(booking.amount_due_on_site),
                  method: t(`method.${method}`),
                })}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={pending}
                  onClick={() => setConfirm(null)}
                >
                  {t("detail.cancel")}
                </Button>
                <Button
                  className="min-h-11"
                  disabled={pending}
                  onClick={() =>
                    run(() => actions.markPaid(booking.id, method))
                  }
                >
                  {pending ? <Spinner /> : null}
                  {t("detail.yes")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div
                role="radiogroup"
                aria-label={t("detail.onSiteMethod")}
                className="grid grid-cols-3 gap-2"
              >
                {METHODS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={method === m}
                    onClick={() => setMethod(m)}
                    className={cn(
                      "focus-visible:ring-ring/50 min-h-11 rounded-md border text-sm outline-none focus-visible:ring-3",
                      method === m
                        ? "border-primary bg-primary text-primary-foreground font-medium"
                        : "border-border bg-card",
                    )}
                  >
                    {t(`method.${m}`)}
                  </button>
                ))}
              </div>
              <Button
                className="min-h-11"
                disabled={pending}
                onClick={() => setConfirm("paid")}
              >
                {labels?.markPaid ?? t("detail.markPaid")}
              </Button>
            </div>
          )
        ) : null}
      </section>

      {/* Booking batal sebelum dibayar tidak punya dokumen (BK104). */}
      {booking.status !== "CANCELLED" || booking.paid_at || booking.paid_on_site_at ? (
        <Button asChild variant="outline" className={ACTION_BUTTON}>
          <Link href={ROUTES.bookingInvoiceDashboard(booking.id)}>
            <FileText />
            {t("detail.downloadInvoice")}
          </Link>
        </Button>
      ) : null}

      {canDecide ? (
        confirm === "reject" ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">{t("detail.rejectAsk")}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                className="min-h-11"
                disabled={pending}
                onClick={() => setConfirm(null)}
              >
                {t("detail.cancel")}
              </Button>
              <Button
                className="min-h-11"
                disabled={pending}
                onClick={() => run(() => actions.decide(booking.id, false))}
              >
                {pending ? <Spinner /> : null}
                {t("detail.rejectConfirm")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              className="min-h-11"
              disabled={pending}
              onClick={() => setConfirm("reject")}
            >
              {t("detail.reject")}
            </Button>
            <Button
              className="h-auto min-h-11 whitespace-normal"
              disabled={pending}
              onClick={() => run(() => actions.decide(booking.id, true))}
            >
              {pending ? <Spinner /> : null}
              {booking.amount_due_now > 0 ? t("detail.approveSend") : t("detail.approve")}
            </Button>
          </div>
        )
      ) : null}

      {live && attendanceDone ? (
        <p
          role="status"
          className="flex items-center gap-2 text-sm font-medium"
        >
          {booking.attended_at ? <Check className="size-4" /> : null}
          {booking.attended_at ? t("detail.attended") : t("detail.noShow")}
        </p>
      ) : null}

      {reschedule.step === "done" ? (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-xl border p-4 text-sm"
        >
          <p className="font-medium">
            {t("detail.rescheduledTo", { when: formatDateTime(reschedule.startISO, locale) })}
          </p>
          <a
            href={rescheduleNoticeLink(booking, reschedule.startISO)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center underline underline-offset-4"
          >
            {t("detail.notifyWhatsapp")}
          </a>
        </div>
      ) : null}

      {reschedule.step === "form" ? (
        <section
          aria-labelledby="booking-reschedule-title"
          className="flex flex-col gap-3 rounded-xl border p-4"
        >
          <h3 id="booking-reschedule-title" className="text-sm font-semibold">
            {t("detail.reschedule")}
          </h3>
          <div className="flex flex-col gap-2">
            <Label htmlFor="reschedule-date">{t("detail.newDate")}</Label>
            <Input
              id="reschedule-date"
              type="date"
              className="min-h-11"
              min={todayISO}
              value={dateISO}
              onChange={(e) => {
                if (!e.target.value) return;
                setDateISO(e.target.value);
                setNewStart(null);
              }}
            />
          </div>
          {booking.court_id && courts.length > 0 ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="reschedule-court">{t("detail.court")}</Label>
              <select
                id="reschedule-court"
                className="border-input bg-background focus-visible:ring-ring/50 min-h-11 w-full rounded-md border px-3 text-sm outline-none focus-visible:ring-3"
                value={targetCourt}
                onChange={(e) => {
                  setTargetCourt(e.target.value);
                  setNewStart(null);
                }}
              >
                <option value="">{t("detail.anyCourt")}</option>
                {courts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label id="reschedule-slot-label">{t("detail.newTime")}</Label>
            <SlotField
              username={username}
              serviceId={booking.service_id}
              staffId={booking.staff_id}
              partySize={booking.party_size}
              durationMinutes={booking.court_id ? booking.duration_minutes : null}
              courtId={booking.court_id && targetCourt ? targetCourt : null}
              excludeBookingId={booking.id}
              dateISO={dateISO}
              value={newStart}
              onChange={setNewStart}
              labelledBy="reschedule-slot-label"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              className="min-h-11"
              disabled={pending}
              onClick={() => {
                setReschedule({ step: "closed" });
                setNewStart(null);
                setError(null);
              }}
            >
              {t("detail.cancel")}
            </Button>
            <Button
              className="min-h-11"
              disabled={pending || !newStart}
              onClick={saveReschedule}
            >
              {pending ? <Spinner /> : null}
              {t("detail.saveSchedule")}
            </Button>
          </div>
        </section>
      ) : null}

      {(live || canCancel) &&
      confirm !== "cancel" &&
      reschedule.step !== "form" ? (
        <div className="grid grid-cols-2 gap-2">
          {live && canAttend && !booking.attended_at ? (
            <Button
              variant="outline"
              className="border-foreground min-h-11"
              disabled={pending}
              onClick={() => run(() => actions.attend(booking.id, true))}
            >
              {pending ? <Spinner /> : null}
              {t("detail.markAttended")}
            </Button>
          ) : null}
          {canReschedule ? (
            <Button
              variant="outline"
              className="min-h-11"
              disabled={pending}
              onClick={() => {
                setError(null);
                setDateISO(jakartaDateISO(new Date(booking.start_datetime)));
                setNewStart(null);
                setTargetCourt("");
                setReschedule({ step: "form" });
              }}
            >
              {booking.court_id ? t("detail.moveSlot") : t("detail.reschedule")}
            </Button>
          ) : null}
          {live && canNoShow && !booking.no_show_at ? (
            <Button
              variant="outline"
              className="min-h-11"
              disabled={pending}
              onClick={() => run(() => actions.attend(booking.id, false))}
            >
              {pending ? <Spinner /> : null}
              {t("detail.noShow")}
            </Button>
          ) : null}
          {canCancel ? (
            <Button
              variant="ghost"
              className="text-destructive min-h-11"
              disabled={pending}
              onClick={() => setConfirm("cancel")}
            >
              {t("detail.cancelBooking")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {live && !attendanceDone && !canAttend ? (
        <p className="text-muted-foreground text-xs">
          {t("detail.attendFrom")}
        </p>
      ) : null}
      {live && !attendanceDone && canAttend && !canNoShow ? (
        <p className="text-muted-foreground text-xs">
          {t("detail.noShowFrom")}
        </p>
      ) : null}
      {live && !attendanceDone ? (
        <p className="text-muted-foreground text-xs">
          {remaining > 0
            ? t("detail.rescheduleLeft", { remaining, max: MAX_RESCHEDULES })
            : t("detail.rescheduleDone", { max: MAX_RESCHEDULES })}
        </p>
      ) : null}

      {confirm === "cancel" ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            {t("detail.cancelAsk", { name: booking.customer_name })}
            {booking.status === "PAID" ? ` ${t("detail.cancelPaidNote")}` : ""}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              className="min-h-11"
              disabled={pending}
              onClick={() => setConfirm(null)}
            >
              {t("detail.back")}
            </Button>
            <Button
              variant="destructive"
              className="min-h-11"
              disabled={pending}
              onClick={() => run(() => actions.cancel(booking.id))}
            >
              {pending ? <Spinner /> : null}
              {t("detail.cancelYes")}
            </Button>
          </div>
        </div>
      ) : null}

      {booking.status === "CANCELLED" ? (
        <p role="status" className="text-sm font-medium">
          {t("status.CANCELLED")}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-foreground text-sm">
          {error}
        </p>
      ) : null}

      <BookingTimeline booking={booking} notifications={notifications} />
    </div>
  );
}
