import Link from "next/link";
import { useTranslations } from "next-intl";
import { CalendarClock, CheckCircle2, Clock, FileText, XCircle } from "lucide-react";

import { AddToCalendarButton } from "@/components/booking-page/add-to-calendar-button";
import { BookingPageShell } from "@/components/booking-page/page-shell";
import { CopyCodeButton } from "@/components/booking/copy-code-button";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button } from "@/components/ui/button";
import type { VisitorLocale } from "@/i18n/locales";
import { buildBookingIcs } from "@/lib/booking/calendar";
import { contactWhatsappText } from "@/lib/booking/contact";
import { CUSTOMER_CANCEL_REASON, type ManageState } from "@/lib/booking/customer-manage";
import { paymentState } from "@/lib/booking/payment-state";
import { REQUEST_EXPIRY_REASON, REQUEST_REJECT_REASON } from "@/lib/booking/payment-mode";
import { formatDateTime, formatDayBlock, formatRupiah, formatSchedule, formatTime } from "@/lib/format";
import { ROUTES } from "@/lib/routes";
import type { PaymentView } from "@/lib/payments/booking-payment";
import type { PaymentMethod } from "@/lib/payments/methods";
import type { ResolvedTheme } from "@/lib/theme/types";
import type { BookingStatus, PaymentMode, TableMode } from "@/types/database";

import { BookingLiveStatus } from "./booking-live-status";
import { CancelBookingButton } from "./cancel-booking-button";
import { ContactButton, type ContactData } from "./contact-sheet";
import { PaymentPanel } from "./payment-panel";
import { FinishButton } from "./finish-button";
import { ReminderSummary } from "./reminder-summary";

export type BookingPageRow = {
  id: string;
  merchant_id: string;
  service_name: string;
  service_price: number;
  start_datetime: string;
  end_datetime: string;
  customer_name: string;
  status: BookingStatus;
  payment_url: string | null;
  paid_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  expires_at: string;
  payment_mode: PaymentMode;
  amount_due_now: number;
  amount_due_on_site: number;
  paid_on_site_at: string | null;
  /** ID pembayaran dari gateway; null bila belum ada tagihan online. */
  payment_reference: string | null;
  service_id: string | null;
  staff_id: string | null;
  attended_at: string | null;
  no_show_at: string | null;
  reschedule_count: number;
  voucher_code: string | null;
  discount_amount: number;
  party_size: number | null;
  table_label: string | null;
  /** Sewa lapangan: nama lapangan yang dipesan. */
  court_name: string | null;
  customer_note: string | null;
  capacity_mode: TableMode;
  /** Untuk /{username}/terima-kasih?e=; bukan token akses. */
  pixel_event_id: string;
};

export type ReminderView = {
  /** Efektif untuk booking ini (Keputusan 17). */
  whatsapp: boolean;
  email: boolean;
  push: boolean;
  /** Kanal yang dinyalakan merchant. */
  channelsOffered: { whatsapp: boolean; email: boolean; push: boolean };
  offsets: { dayBefore: boolean; sameDay: boolean };
};

/** Cara bayar booking PENDING: metode yang tersedia, metode awal, dan kode aktif bila ada. */
export type PayInfo = {
  methods: PaymentMethod[];
  defaultMethod: PaymentMethod | null;
  active: PaymentView | null;
};

type ViewProps = {
  /** Bahasa halaman pengunjung; tanggal dan pesan WhatsApp ikut bahasa ini. */
  locale?: VisitorLocale;
  /** Token akses dari URL; dipakai tombol bayar untuk permintaan yang disetujui. */
  token: string;
  booking: BookingPageRow;
  merchantName: string;
  merchantUsername: string | null;
  /** Akun demo: pita penanda di atas halaman. */
  isDemo?: boolean;
  theme: ResolvedTheme;
  isExpiredPending: boolean;
  code: string;
  manage: ManageState;
  policy: string[];
  contact: ContactData;
  /** null = tidak tersedia (paket, status, atau semua kanal dimatikan merchant). */
  reminders: ReminderView | null;
  /** Diisi Task 9; Task 6 merender null. */
  pushPrompt?: React.ReactNode;
  /** null bila booking bukan PENDING. */
  pay?: PayInfo | null;
  /** PENDING lewat expires_at tetapi masih masa tenggang: pembayaran bisa masih masuk. */
  grace?: boolean;
};

const hasContact = (c: ContactData) => c.whatsapp !== null || c.others.length > 0;
const ACTION_CLASS = "min-h-11 flex-1";

/** Tampilan murni /pesanan/[token]: tanpa query, supaya bisa dipakai Storybook. */
export function BookingStatusView({
  locale = "id",
  token,
  booking,
  merchantName,
  merchantUsername,
  isDemo = false,
  theme,
  isExpiredPending,
  code,
  manage,
  policy,
  contact,
  reminders,
  pushPrompt,
  pay = null,
  grace = false,
}: ViewProps) {
  const t = useTranslations("order");
  const whatsappText = contactWhatsappText({
    merchantName,
    customerName: booking.customer_name,
    code,
    startISO: booking.start_datetime,
    locale,
  });
  const contactButton = hasContact(contact) ? (
    <ContactButton merchantName={merchantName} whatsappText={whatsappText} contact={contact} className="min-h-11 w-full" />
  ) : null;
  return (
    <BookingPageShell theme={theme} demo={isDemo}>
      <header className="flex flex-col gap-1">
        <LanguageSwitcher current={locale} className="self-end" />
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{t("view.title")}</h1>
        <p className="text-muted-foreground text-sm">{merchantName}</p>
      </header>

      {booking.status === "PAID" || booking.status === "CONFIRMED" ? (
        <Booked
          locale={locale}
          token={token}
          booking={booking}
          merchantName={merchantName}
          merchantUsername={merchantUsername}
          code={code}
          manage={manage}
          policy={policy}
          contact={contact}
          whatsappText={whatsappText}
          reminders={reminders}
          pushPrompt={pushPrompt}
        />
      ) : booking.status === "CANCELLED" || isExpiredPending ? (
        <ExpiredOrCancelled
          token={token}
          booking={booking}
          merchantName={merchantName}
          merchantUsername={merchantUsername}
          isExpiredPending={isExpiredPending}
        />
      ) : booking.status === "REQUESTED" ? (
        <Requested locale={locale} booking={booking} merchantName={merchantName} contactButton={contactButton}>
          {manage.cancel.allowed ? <CancelBookingButton token={token} policy={policy} /> : null}
        </Requested>
      ) : (
        <Pending
          locale={locale}
          token={token}
          booking={booking}
          merchantName={merchantName}
          pay={pay}
          grace={grace}
          // Permintaan yang disetujui dan belum punya kode: pelanggan memilih cara bayar.
          approved={booking.payment_mode === "REQUEST" && !booking.payment_url && !pay?.active}
          contactButton={contactButton}
        />
      )}
      {booking.status !== "PAID" && booking.status !== "CONFIRMED" && booking.status !== "CANCELLED" && !isExpiredPending ? (
        // Sebelum dibayar isinya Tagihan; yang batal atau kedaluwarsa tidak punya invoice (404).
        <Button asChild variant="outline" className={ACTION_CLASS}>
          <Link href={ROUTES.bookingInvoice(token)}>
            <FileText aria-hidden />
            {t("common.invoice")}
          </Link>
        </Button>
      ) : null}
    </BookingPageShell>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground shrink-0">{label}</dt>
      <dd className="text-right font-medium text-balance">{children}</dd>
    </div>
  );
}

/** Jumlah tamu, meja, dan catatan; hanya untuk booking yang menyimpannya. */
function ReservationRows({ booking }: { booking: BookingPageRow }) {
  const t = useTranslations("order.view");
  return (
    <>
      {booking.court_name ? <Row label={t("court")}>{booking.court_name}</Row> : null}
      {booking.party_size ? (
        <Row label={t("guests")}>
          {booking.capacity_mode !== "NONE"
            ? t("tableFor", { count: booking.party_size })
            : t("people", { count: booking.party_size })}
        </Row>
      ) : null}
      {booking.table_label ? <Row label={t("table")}>{t("tableLabel", { label: booking.table_label })}</Row> : null}
      {booking.customer_note ? <Row label={t("note")}>{booking.customer_note}</Row> : null}
    </>
  );
}

/** Harga asli dan potongan voucher; hanya muncul bila ada diskon. */
function VoucherRows({ booking }: { booking: BookingPageRow }) {
  const t = useTranslations("order.view");
  if (!(booking.discount_amount > 0)) return null;
  return (
    <>
      <Row label={t("servicePrice")}>{formatRupiah(Number(booking.service_price))}</Row>
      <Row label={booking.voucher_code ? t("voucher", { code: booking.voucher_code }) : t("voucherNoCode")}>
        {"\u2212"}{formatRupiah(Number(booking.discount_amount))}
      </Row>
    </>
  );
}

function Booked({
  locale,
  token,
  booking,
  merchantName,
  merchantUsername,
  code,
  manage,
  policy,
  contact,
  whatsappText,
  reminders,
  pushPrompt,
}: {
  locale: VisitorLocale;
  token: string;
  booking: BookingPageRow;
  merchantName: string;
  merchantUsername: string | null;
  code: string;
  manage: ManageState;
  policy: string[];
  contact: ContactData;
  whatsappText: string;
  reminders: ReminderView | null;
  pushPrompt?: React.ReactNode;
}) {
  const t = useTranslations("order");
  const confirmed = booking.status === "CONFIRMED";
  const { month, day } = formatDayBlock(booking.start_datetime, locale);
  const ics = buildBookingIcs({
    uid: booking.id,
    title: t("view.icsTitle", { service: booking.service_name, merchant: merchantName }),
    startUtc: booking.start_datetime,
    endUtc: booking.end_datetime,
    location: merchantName,
  });

  const pay = paymentState({
    status: booking.status,
    amountDueNow: Number(booking.amount_due_now),
    amountDueOnSite: Number(booking.amount_due_on_site),
    paidOnSiteAt: booking.paid_on_site_at,
  });

  return (
    <div className="flex flex-col gap-6">
      {/* Kartu terbalik (latar = warna teks tema) supaya menonjol dan kontras tetap dari token. */}
      <section aria-labelledby="kode-h" className="bg-foreground text-background flex flex-col gap-2.5 rounded-[var(--radius)] p-4">
        <h2 id="kode-h" className="text-sm font-medium opacity-80">{t("view.code")}</h2>
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-3xl font-medium tracking-wider">{code}</span>
          <CopyCodeButton
            code={code}
            copyLabel={t("common.copy")}
            copiedLabel={t("common.copied")}
            className="border-background/50 text-background hover:bg-background/15 hover:text-background focus-visible:border-background focus-visible:ring-background/60 bg-transparent"
          />
        </div>
        <p className="text-sm text-pretty opacity-80">{t("view.codeHint", { merchant: merchantName })}</p>
      </section>
      {confirmed ? (
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">
            {booking.capacity_mode !== "NONE" ? t("view.tableBooked") : t("view.slotBooked")}
          </h2>
          <p className="text-muted-foreground text-sm">{t("view.seeYou", { name: booking.customer_name.split(" ")[0] })}</p>
        </div>
      ) : null}
      <div className="border-border bg-card flex items-center gap-4 rounded-[var(--radius)] border p-4">
        <div className="border-border flex w-16 shrink-0 flex-col items-center border-r pr-4">
          <span className="text-muted-foreground text-sm">{month}</span>
          <span className="text-3xl leading-none font-semibold">{day}</span>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-medium text-balance">{booking.service_name}</span>
          <span className="text-muted-foreground text-sm text-pretty">
            {formatSchedule(booking.start_datetime, booking.end_datetime, locale)}
          </span>
        </div>
      </div>

      <dl className="flex flex-col gap-3 text-sm">
        <Row label={t("view.name")}>{booking.customer_name}</Row>
        <ReservationRows booking={booking} />
        <VoucherRows booking={booking} />
        <Row label={t("view.status")}>
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="size-4" aria-hidden />
            {t("view.confirmed")}
          </span>
        </Row>
      </dl>

      <div className="flex flex-wrap gap-2">
        {manage.reschedule.allowed ? (
          <Button asChild variant="outline" className={ACTION_CLASS}>
            <Link href={ROUTES.bookingReschedule(token)}>
              <CalendarClock aria-hidden />
              {t("view.reschedule")}
            </Link>
          </Button>
        ) : null}
        {hasContact(contact) ? (
          <ContactButton merchantName={merchantName} whatsappText={whatsappText} contact={contact} className={ACTION_CLASS} />
        ) : null}
        <AddToCalendarButton ics={ics} fileName="booking.ics" label={t("view.calendar")} className={ACTION_CLASS} />
        <Button asChild variant="outline" className={ACTION_CLASS}>
          <Link href={ROUTES.bookingInvoice(token)}>
            <FileText aria-hidden />
            {t("common.invoice")}
          </Link>
        </Button>
      </div>

      {pay ? (
        <section aria-labelledby="bayar-h" className="border-border bg-card flex flex-col gap-2 rounded-[var(--radius)] border p-4 text-sm">
          <h2 id="bayar-h" className="font-medium">{t("view.payment")}</h2>
          <Row label={booking.status === "PAID" && !booking.paid_on_site_at ? t("view.paidQris") : t("view.paid")}>
            {formatRupiah(pay.paid)}
          </Row>
          {booking.payment_reference ? (
            <Row label={t("view.paymentId")}>
              <span className="text-muted-foreground font-mono text-xs break-all">{booking.payment_reference}</span>
            </Row>
          ) : null}
          <Row label={t("view.restOnSite")}>
            {formatRupiah(pay.rest)}
            {confirmed && pay.rest > 0 ? (
              <span className="text-muted-foreground block text-xs font-normal">{t("view.paidAtService")}</span>
            ) : null}
          </Row>
        </section>
      ) : null}

      {pushPrompt ?? null}
      {reminders ? <ReminderSummary locale={locale} token={token} startISO={booking.start_datetime} reminders={reminders} /> : null}

      <section className="border-border bg-card flex flex-col gap-2 rounded-[var(--radius)] border p-4">
        <h2 className="font-medium">{t("view.policy", { merchant: merchantName })}</h2>
        {policy.map((line) => (
          <p key={line} className="text-muted-foreground text-sm text-pretty">
            {line}
          </p>
        ))}
      </section>

      <div className="flex flex-col gap-3">
        {booking.status === "PAID" && merchantUsername ? (
          <FinishButton username={merchantUsername} eventId={booking.pixel_event_id} />
        ) : null}
        {manage.cancel.allowed ? <CancelBookingButton token={token} policy={policy} /> : null}
        {merchantUsername ? (
          <a
            href={ROUTES.merchantPage(merchantUsername)}
            className="text-muted-foreground hover:text-foreground text-center text-sm underline underline-offset-4"
          >
            {t("view.backToMerchant", { merchant: merchantName })}
          </a>
        ) : null}
      </div>

      <p className="text-muted-foreground text-sm text-pretty">{t("view.keepPage")}</p>
    </div>
  );
}

function ExpiredOrCancelled({
  token,
  booking,
  merchantName,
  merchantUsername,
  isExpiredPending,
}: {
  token: string;
  booking: BookingPageRow;
  merchantName: string;
  merchantUsername: string | null;
  isExpiredPending: boolean;
}) {
  // Sama dengan load.ts: batal setelah dibayar tetap punya invoice; batal sebelum dibayar tidak (BK104).
  const hasInvoice = booking.status === "CANCELLED" && Boolean(booking.paid_at || booking.paid_on_site_at);
  const rejected =
    booking.status === "CANCELLED" && booking.cancel_reason === REQUEST_REJECT_REASON;
  const unanswered =
    (booking.status === "CANCELLED" && booking.cancel_reason === REQUEST_EXPIRY_REASON) ||
    (booking.status === "REQUESTED" && isExpiredPending);
  const byCustomer = booking.status === "CANCELLED" && booking.cancel_reason === CUSTOMER_CANCEL_REASON;
  const isRequestEnd = rejected || unanswered || byCustomer;
  const t = useTranslations("order.view");
  const tOrder = useTranslations("order");
  return (
    <div className="border-border bg-card flex flex-col items-center gap-3 rounded-[var(--radius)] border p-6 text-center">
      <XCircle className="text-destructive size-10" aria-hidden />
      <div className="flex flex-col gap-1">
        <span className="font-medium">
          {rejected
            ? t("rejected")
            : unanswered
              ? t("unanswered")
              : byCustomer
                ? t("cancelledByYou")
                : booking.status === "CANCELLED"
                ? t("cancelled")
                : t("expired")}
        </span>
        <p className="text-muted-foreground text-sm text-pretty">
          {/* Alasan batal ditulis merchant atau sistem, tampil apa adanya. */}
          {t("released", { reason: booking.cancel_reason && !isRequestEnd ? ` ${booking.cancel_reason}.` : "" })}
        </p>
      </div>

      {hasInvoice ? (
        <Button asChild variant="outline" className="min-h-11">
          <Link href={ROUTES.bookingInvoice(token)}>
            <FileText aria-hidden />
            {tOrder("common.invoice")}
          </Link>
        </Button>
      ) : null}
      {merchantUsername ? (
        <Button asChild variant="outline">
          <a href={ROUTES.merchantPage(merchantUsername)}>{t("rebook", { merchant: merchantName })}</a>
        </Button>
      ) : null}
    </div>
  );
}

function Pending({
  locale,
  token,
  booking,
  merchantName,
  pay,
  grace,
  approved,
  contactButton,
}: {
  locale: VisitorLocale;
  token: string;
  booking: BookingPageRow;
  merchantName: string;
  pay: PayInfo | null;
  grace: boolean;
  approved: boolean;
  contactButton: React.ReactNode;
}) {
  const t = useTranslations("order.view");
  const amountNow = Number(booking.amount_due_now);
  return (
    <div className="flex flex-col gap-6">
      {approved ? (
        <div className="border-border bg-card flex flex-col items-center gap-3 rounded-[var(--radius)] border p-6 text-center">
          <CheckCircle2 className="size-10" aria-hidden />
          <div className="flex flex-col gap-1">
            <h2 className="font-medium">{t("approved")}</h2>
            <p className="text-muted-foreground text-sm text-pretty">
              {t("approvedHint", { amount: formatRupiah(amountNow), time: formatTime(booking.expires_at) })}
            </p>
          </div>
        </div>
      ) : null}
      {/* Panel bayar diteruskan sebagai children ke BookingLiveStatus (BUKAN
          dirender langsung) -- I4: begitu polling mengonfirmasi status
          terminal, BookingLiveStatus berhenti menampilkan children ini supaya
          kode bayar yang sudah lunas tidak terlihat mengundang dibayar lagi. */}
      <BookingLiveStatus bookingId={booking.id} expiresAt={booking.expires_at}>
        {grace ? (
          <div className="border-border bg-card flex flex-col items-center gap-2 rounded-[var(--radius)] border p-6 text-center">
            <Clock className="size-10" aria-hidden />
            <h2 className="font-medium">{t("grace")}</h2>
            <p className="text-muted-foreground text-sm text-pretty">{t("graceHint")}</p>
          </div>
        ) : (
          <PaymentPanel
            token={token}
            merchantName={merchantName}
            amount={amountNow}
            amountOnSite={Number(booking.amount_due_on_site)}
            methods={pay?.methods ?? []}
            defaultMethod={pay?.defaultMethod ?? null}
            initial={pay?.active ?? null}
            paymentMode={booking.payment_mode}
          />
        )}
      </BookingLiveStatus>

      <dl className="border-border flex flex-col gap-3 border-t pt-4 text-sm">
        <Row label={t("service")}>{booking.service_name}</Row>
        <Row label={t("schedule")}>{formatSchedule(booking.start_datetime, booking.end_datetime, locale)}</Row>
        <Row label={t("name")}>{booking.customer_name}</Row>
        <ReservationRows booking={booking} />
        <VoucherRows booking={booking} />
      </dl>
      {contactButton}
    </div>
  );
}

function Summary({ locale, booking }: { locale: VisitorLocale; booking: BookingPageRow }) {
  const t = useTranslations("order.view");
  return (
    <dl className="border-border flex flex-col gap-3 border-t pt-4 text-sm">
      <Row label={t("service")}>{booking.service_name}</Row>
      <Row label={t("schedule")}>{formatSchedule(booking.start_datetime, booking.end_datetime, locale)}</Row>
      <Row label={t("name")}>{booking.customer_name}</Row>
      <ReservationRows booking={booking} />
        <VoucherRows booking={booking} />
      {booking.amount_due_now > 0 ? (
        <Row label={t("payAfterApproval")}>{formatRupiah(Number(booking.amount_due_now))}</Row>
      ) : null}
      {booking.amount_due_on_site > 0 ? (
        <Row label={t("payOnSite")}>{formatRupiah(Number(booking.amount_due_on_site))}</Row>
      ) : null}
    </dl>
  );
}

function Requested({
  locale,
  booking,
  merchantName,
  contactButton,
  children,
}: {
  locale: VisitorLocale;
  booking: BookingPageRow;
  merchantName: string;
  contactButton: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useTranslations("order.view");
  return (
    <div className="flex flex-col gap-6">
      <div className="border-border bg-card flex flex-col items-center gap-3 rounded-[var(--radius)] border p-6 text-center">
        <Clock className="size-10" aria-hidden />
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">{t("requestSent")}</h2>
          <p className="text-muted-foreground text-sm text-pretty">
            {t("requestSentHint", { merchant: merchantName, time: formatDateTime(booking.expires_at, locale) })}
          </p>
        </div>
      </div>
      <Summary locale={locale} booking={booking} />
      {contactButton}
      {children}
    </div>
  );
}
