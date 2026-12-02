import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { PaymentBadge } from "@/components/booking/payment-badge";
import { bookingCode } from "@/lib/booking/customer-manage";
import { groupByJakartaDay } from "@/lib/booking/dashboard";
import { paymentState } from "@/lib/booking/payment-state";
import type { Locale } from "@/i18n/locales";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import { type BookingListItem, getDisplayStatus } from "./booking-state";
import { dayHeading, paymentBadgeText, paymentNoteText, seatLabel } from "./booking-text";

/**
 * Sel Pembayaran: lencana status bayar plus keterangan. Booking batal atau
 * kedaluwarsa tidak punya status bayar, jadi tampil sebagai lencana status biasa.
 * Hari ini memakai sel yang sama dengan `attendance={false}` (kehadiran punya kolom sendiri).
 */
export function PaymentCell({
  booking: b,
  nowMs,
  attendance = true,
}: {
  booking: BookingListItem;
  nowMs: number;
  attendance?: boolean;
}) {
  const t = useTranslations("bookings");
  const display = getDisplayStatus(b, nowMs);
  const pay =
    display === "EXPIRED"
      ? null
      : paymentState({
          status: b.status,
          amountDueNow: b.amount_due_now,
          amountDueOnSite: b.amount_due_on_site,
          paidOnSiteAt: b.paid_on_site_at,
        });
  if (!pay) return <Badge variant="outline">{t(`status.${display}`)}</Badge>;

  const notes: string[] = [];
  const note = paymentNoteText(t, { status: b.status, expiresAt: b.expires_at }, pay, nowMs);
  if (note) notes.push(note);
  if (attendance && b.attended_at) notes.push(t("pay.attended"));
  else if (attendance && b.no_show_at) notes.push(t("pay.noShow"));
  return (
    <div className="flex flex-col items-start gap-0.5">
      <PaymentBadge group={pay.group} label={paymentBadgeText(t, pay, b.amount_due_now)} />
      {notes.map((n) => (
        <span key={n} className="text-muted-foreground text-xs">
          {n}
        </span>
      ))}
    </div>
  );
}

function CodeChip({ id }: { id: string }) {
  return <span className="bg-muted rounded px-1.5 py-0.5 font-mono text-xs">{bookingCode(id)}</span>;
}

/**
 * Daftar booking per hari WIB: tabel mulai `md`, item bertumpuk di bawahnya.
 * Tampilan murni -- `nowMs` dan `todayISO` dihitung di server (lihat komentar
 * nowMs di getDisplayStatus). Baris adalah tautan ke `hrefFor(id)`.
 */
export function BookingsTable({
  rows,
  nowMs,
  todayISO,
  selectedId,
  hrefFor,
}: {
  rows: BookingListItem[];
  nowMs: number;
  todayISO: string;
  selectedId: string | null;
  hrefFor: (id: string) => string;
}) {
  const t = useTranslations("bookings");
  const locale = useLocale() as Locale;
  const groups = groupByJakartaDay(rows);
  const heading = (dateISO: string) => dayHeading(t, locale, dateISO, todayISO);
  const seat = (b: BookingListItem) => seatLabel(t, b);

  return (
    <>
      <div className="hidden overflow-hidden rounded-xl border md:block">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-muted-foreground text-left">
            <tr>
              <th scope="col" className="px-4 py-2.5 font-medium">{t("table.code")}</th>
              <th scope="col" className="px-4 py-2.5 font-medium">{t("table.time")}</th>
              <th scope="col" className="px-4 py-2.5 font-medium">{t("table.customer")}</th>
              <th scope="col" className="px-4 py-2.5 font-medium">{t("table.service")}</th>
              <th scope="col" className="px-4 py-2.5 font-medium">{t("table.payment")}</th>
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.dateISO} className="border-t">
              <tr className="bg-muted/30">
                <th colSpan={5} scope="colgroup" className="px-4 py-2 text-left text-xs font-medium">
                  {heading(group.dateISO)}
                </th>
              </tr>
              {group.rows.map((b) => {
                const selected = b.id === selectedId;
                return (
                  <tr key={b.id} aria-current={selected ? "true" : undefined} className={cn("border-t align-top", selected && "bg-muted")}>
                    <td className="px-4 py-3">
                      <CodeChip id={b.id} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">{formatTime(b.start_datetime)}</td>
                    <td className="px-4 py-3">
                      <Link
                        href={hrefFor(b.id)}
                        scroll={false}
                        className="inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
                      >
                        {b.customer_name}
                      </Link>
                      <p className="text-muted-foreground -mt-2.5">{b.customer_whatsapp}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p>{b.service_name}</p>
                      {b.court_name ? <p className="text-muted-foreground">{b.court_name}</p> : null}
                      {b.staff_name ? <p className="text-muted-foreground">{b.staff_name}</p> : null}
                      {seat(b) ? <p className="text-muted-foreground">{seat(b)}</p> : null}
                      {b.source === "MANUAL" ? <p className="text-muted-foreground">{t("table.manual")}</p> : null}
                    </td>
                    <td className="px-4 py-3">
                      <PaymentCell booking={b} nowMs={nowMs} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>

      <div className="space-y-4 md:hidden">
        {groups.map((group) => (
          <section key={group.dateISO} aria-label={heading(group.dateISO)}>
            <h2 className="text-muted-foreground mb-1.5 text-xs font-medium">{heading(group.dateISO)}</h2>
            <ul className="divide-y rounded-xl border">
              {group.rows.map((b) => (
                <li key={b.id}>
                  <Link
                    href={hrefFor(b.id)}
                    scroll={false}
                    aria-current={b.id === selectedId ? "true" : undefined}
                    className={cn("flex min-h-14 items-center gap-3 px-4 py-2.5", b.id === selectedId && "bg-muted")}
                  >
                    <span className="font-medium tabular-nums">{formatTime(b.start_datetime)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{b.customer_name}</span>
                      <span className="text-muted-foreground block font-mono text-xs">{bookingCode(b.id)}</span>
                      <span className="text-muted-foreground block truncate text-sm">{b.service_name}</span>
                      {seat(b) ? <span className="text-muted-foreground block truncate text-sm">{seat(b)}</span> : null}
                    </span>
                    <PaymentCell booking={b} nowMs={nowMs} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
