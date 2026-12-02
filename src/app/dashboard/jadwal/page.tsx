import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";

import { validationText } from "@/lib/i18n-errors";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { ScheduleList } from "@/components/schedule/schedule-list";
import { ScheduleLegend, ScheduleView } from "@/components/schedule/schedule-view";
import { requireMerchant } from "@/lib/auth/session";
import { codeToIdRange } from "@/lib/booking/booking-code";
import {
  hourWindow,
  pickColumnMode,
  scheduleColumns,
  weekDays,
  type ScheduleViewKind as View,
} from "@/lib/booking/schedule-columns";
import { isoDayOfWeek, jakartaDateISO, jakartaWallClockToUtc } from "@/lib/booking/slots";
import type { Locale } from "@/i18n/locales";
import { formatDate, formatLongDate } from "@/lib/format";
import { LOCALE_TAG } from "@/i18n/locales";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { bookingSearchSchema } from "@/lib/validations/booking";
import { cn } from "@/lib/utils";

import { gridLabels } from "../lapangan/grid-labels";
import {
  buildScheduleGrid,
  countsText,
  fitHours,
  holdsSlot,
  OTHER_COLUMN,
  parseScheduleDate,
  shiftDateISO,
  type ScheduleBooking,
} from "../lapangan/schedule-grid";
import { cancelBooking, decideRequest, markAttendance, markPaidOnSite, rescheduleBooking } from "../bookings/actions";
import { BookingDetailPanel } from "../bookings/booking-detail-panel";
import { BookingDetailShell } from "../bookings/booking-detail-shell";
import { parsePaymentFilter } from "../bookings/booking-state";
import { BookingsFilters } from "../bookings/bookings-filters";
import { applyBookingFilters } from "../bookings/bookings-query";
import { loadNotifications, loadOrigin, loadSelectedBooking, loadServiceCourts } from "../bookings/loaders";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("schedule");
  return { title: t("title") };
}

/** Satu query per sumber; booking satu query untuk seluruh rentang. Semua difilter merchant_id. */
async function loadSchedule(merchantId: string, rangeStart: string, rangeEnd: string) {
  const supabase = await createClient();
  const [services, courts, settings, staff, tables, windows, bookings] = await Promise.all([
    supabase.from("services").select("court_unit_minutes").eq("merchant_id", merchantId).not("court_unit_minutes", "is", null).eq("is_active", true),
    supabase.from("courts").select("id, name, environment, is_active").eq("merchant_id", merchantId).order("sort_order").order("name"),
    supabase.from("merchant_settings").select("table_mode").eq("merchant_id", merchantId).maybeSingle(),
    supabase.from("staff").select("id, name, role, is_active").eq("merchant_id", merchantId).order("sort_order").order("name"),
    supabase.from("dining_tables").select("id, name, max_seats").eq("merchant_id", merchantId).order("sort_order").order("name"),
    supabase.from("availability").select("day_of_week, start_time, end_time").eq("merchant_id", merchantId),
    supabase
      .from("bookings")
      .select(
        "id, court_id, table_id, staff_id, customer_name, service_name, start_datetime, end_datetime, status, amount_due_now, amount_due_on_site, paid_on_site_at, expires_at",
      )
      .eq("merchant_id", merchantId)
      .gte("start_datetime", rangeStart)
      .lt("start_datetime", rangeEnd)
      .order("start_datetime"),
  ]);
  const error = services.error ?? courts.error ?? settings.error ?? staff.error ?? tables.error ?? windows.error ?? bookings.error;
  if (error) throw error;
  return {
    services: services.data ?? [],
    courts: courts.data ?? [],
    tableMode: settings.data?.table_mode ?? "NONE",
    staff: staff.data ?? [],
    tables: tables.data ?? [],
    windows: windows.data ?? [],
    bookings: bookings.data ?? [],
  };
}

/** Booking pertama yang cocok dengan kode (semua tanggal) atau nama/WhatsApp (rentang ini); `failed` bila query gagal. */
async function findBooking(merchantId: string, term: string, rangeStart: string, rangeEnd: string) {
  const supabase = await createClient();
  let query = supabase.from("bookings").select("id, start_datetime").eq("merchant_id", merchantId).neq("status", "CANCELLED");
  if (!codeToIdRange(term)) query = query.gte("start_datetime", rangeStart).lt("start_datetime", rangeEnd);
  const { data, error } = await applyBookingFilters(query, {
    searchTerm: term,
    bayar: null,
  })
    .order("start_datetime")
    .limit(1);
  if (error) {
    console.error("[dashboard/jadwal] gagal mencari booking", { merchantId, error });
    return { failed: true, hit: null };
  }
  return { failed: false, hit: data?.[0] ?? null };
}

type ScheduleT = Awaited<ReturnType<typeof getTranslations<"schedule">>>;

/** "23 sampai 29 November" atau "30 November sampai 6 Desember". */
function weekLabel(days: string[], locale: Locale, t: ScheduleT): string {
  if (locale !== "id") {
    return t("weekRange", { from: formatDate(`${days[0]}T12:00:00+07:00`, locale), to: formatDate(`${days[6]}T12:00:00+07:00`, locale) });
  }
  const short = (d: string) =>
    formatLongDate(`${d}T12:00:00+07:00`)
      .replace(/^\S+, /, "")
      .replace(/ \d{4}$/, "");
  const [first, last] = [short(days[0]), short(days[6])];
  return t("weekRange", { from: first.split(" ")[1] === last.split(" ")[1] ? first.split(" ")[0] : first, to: last });
}

export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    date?: string;
    bayar?: string;
    b?: string;
    q?: string;
  }>;
}) {
  const t = await getTranslations("schedule");
  const tCourts = await getTranslations("courts");
  const tEnv = await getTranslations("courts.environment");
  const locale = (await getLocale()) as Locale;
  const raw = await searchParams;
  const { user, merchant } = await requireMerchant();
  const todayISO = jakartaDateISO(new Date());
  const dateISO = parseScheduleDate(raw.date, todayISO);
  const bayar = parsePaymentFilter(raw.bayar);
  // Rentang dimuat seminggu penuh bila tampilan belum jelas; dipersempit setelah mode diketahui.
  const requested: View | null = raw.view === "hari" || raw.view === "minggu" ? raw.view : null;
  const week = weekDays(dateISO);
  const rangeOf = (v: View) => {
    const from = v === "minggu" ? week[0] : dateISO;
    const start = jakartaWallClockToUtc(from, "00:00").toISOString();
    return {
      start,
      end: new Date(Date.parse(start) + (v === "minggu" ? 7 : 1) * 86_400_000).toISOString(),
    };
  };
  const loadRange = rangeOf(requested ?? "minggu");

  const header = (
    <PageHeader
      title={t("title")}
      action={
        <Link
          href={ROUTES.newBooking}
          className="bg-primary text-primary-foreground inline-flex h-11 items-center rounded-lg px-4 text-sm font-medium"
        >
          {t("manual")}
        </Link>
      }
    />
  );

  let data: Awaited<ReturnType<typeof loadSchedule>>;
  try {
    data = await loadSchedule(user.id, loadRange.start, loadRange.end);
  } catch (error) {
    console.error("[dashboard/jadwal] gagal memuat jadwal", {
      merchantId: user.id,
      error,
    });
    return (
      <>
        {header}
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border p-4 text-sm">
          <span className="flex-1">{t("loadFailed")}</span>
          <Link
            href={`${ROUTES.schedule}?date=${dateISO}${requested ? `&view=${requested}` : ""}`}
            className="inline-flex h-11 items-center rounded-lg border px-3"
          >
            {t("retry")}
          </Link>
        </div>
      </>
    );
  }

  const mode = pickColumnMode({
    hasCourtService: data.services.length > 0 && data.courts.some((c) => c.is_active),
    tableMode: data.tableMode,
    activeStaffCount: data.staff.filter((s) => s.is_active).length,
  });
  const defaultView: View = mode === "day" ? "minggu" : "hari";
  const view: View = requested ?? defaultView;
  const range = rangeOf(view);
  const href = (p: { view?: View; date?: string; bayar?: string | null; b?: string }) => {
    const usp = new URLSearchParams({
      view: p.view ?? view,
      date: p.date ?? dateISO,
    });
    const pay = p.bayar === undefined ? bayar : p.bayar;
    if (pay) usp.set("bayar", pay);
    if (p.b) usp.set("b", p.b);
    return `${ROUTES.schedule}?${usp}`;
  };

  // Pencarian: kode di tanggal lain membuka tanggalnya; hasil dibuka di panel detail.
  const rawQ = raw.q ?? "";
  const searchParsed = rawQ ? bookingSearchSchema.safeParse(rawQ) : null;
  let searchMessage = searchParsed && !searchParsed.success ? validationText(await getTranslations("validation"), searchParsed.error.issues[0]?.message ?? "", t("searchInvalid")) : null;
  if (searchParsed?.success && searchParsed.data) {
    const { failed, hit } = await findBooking(user.id, searchParsed.data, range.start, range.end);
    if (hit) redirect(href({ date: jakartaDateISO(new Date(hit.start_datetime)), bayar: null, b: hit.id }));
    searchMessage = failed
      ? t("searchFailed")
      : t("searchNone");
  }

  // Bandingkan instant, bukan string: Postgres mengirim "+00:00", toISOString memakai "Z".
  const [fromMs, toMs] = [Date.parse(range.start), Date.parse(range.end)];
  const rows = data.bookings.filter((b) => Date.parse(b.start_datetime) >= fromMs && Date.parse(b.start_datetime) < toMs);
  const bookings: ScheduleBooking[] = rows.map((b) => ({
    id: b.id,
    courtId: b.court_id,
    tableId: b.table_id,
    staffId: b.staff_id,
    expiresAt: b.expires_at,
    customerName: b.customer_name,
    serviceName: b.service_name,
    startISO: b.start_datetime,
    endISO: b.end_datetime,
    status: b.status,
    amountDueNow: b.amount_due_now,
    amountDueOnSite: b.amount_due_on_site,
    paidOnSiteAt: b.paid_on_site_at,
  }));

  const nowMs = new Date().getTime();
  // Jumlah menit baris dan kolom nonaktif hanya dari booking yang masih menahan jam.
  const holding = bookings.filter((b) => holdsSlot(b, nowMs));
  const built = scheduleColumns({
    mode,
    view,
    dateISO,
    sources: { courts: data.courts, tables: data.tables, staff: data.staff },
    bookings: holding,
  });
  const { byDay, columnOf } = built;
  // scheduleColumns menghasilkan teks Indonesia; hanya id kolom yang dipakai logika, jadi nama dan catatan diganti di sini.
  const tag = LOCALE_TAG[locale];
  const dayFmt = (id: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(tag, { ...options, timeZone: "UTC" }).format(new Date(`${id}T12:00:00Z`));
  const columns =
    locale === "id"
      ? built.columns
      : built.columns.map((col) => {
          if (byDay) return { ...col, name: dayFmt(col.id, { weekday: "long" }), note: dayFmt(col.id, { day: "numeric", month: "short" }) };
          const court = mode === "court" ? data.courts.find((x) => x.id === col.id) : undefined;
          if (court) return { ...col, note: tEnv(court.environment) };
          const table = mode === "table" ? data.tables.find((x) => x.id === col.id) : undefined;
          return table ? { ...col, note: t("tableSeats", { count: table.max_seats }) } : col;
        });
  const labels = gridLabels(tCourts);

  const dows = new Set(view === "minggu" ? [1, 2, 3, 4, 5, 6, 7] : [isoDayOfWeek(dateISO)]);
  const { startHour, endHour } = fitHours(hourWindow(data.windows.filter((w) => dows.has(w.day_of_week))), holding, nowMs);
  // WIB = UTC+7 tanpa menit, jadi menit UTC sama dengan menit Jakarta.
  const offHour = (iso: string) => new Date(iso).getUTCMinutes() !== 0;
  const rowMinutes =
    data.services.some((s) => s.court_unit_minutes === 30) || holding.some((b) => offHour(b.startISO) || offHour(b.endISO)) ? 30 : 60;
  const grid = buildScheduleGrid({ columns, bookings, columnOf, startHour, endHour, rowMinutes, paymentFilter: bayar, nowMs }, labels);
  const visible = grid.columns.some((col) => col.blocks.length > 0);

  const selected = await loadSelectedBooking(raw.b, user.id);
  const [notifications, origin, serviceCourts] = selected
    ? await Promise.all([
        loadNotifications(selected.id, user.id),
        loadOrigin(selected.id, user.id),
        selected.court_id ? loadServiceCourts(selected.service_id, user.id) : Promise.resolve([]),
      ])
    : [null, null, []];

  const hrefBase = href({});
  const addHref = (columnId: string, time: string) => {
    const date = byDay ? columnId : dateISO;
    const court = mode === "court" && !byDay && columnId !== OTHER_COLUMN.id ? `&court=${columnId}` : "";
    return `${ROUTES.newBooking}?date=${date}${court}&time=${time}`;
  };
  const step = view === "minggu" ? 7 : 1;
  const dayText = formatLongDate(`${dateISO}T12:00:00+07:00`, locale);
  const dateLabel = view === "minggu" ? weekLabel(week, locale, t) : locale === "id" ? dayText.replace(/ \d{4}$/, "") : dayText;
  const navBtn = "inline-flex size-11 items-center justify-center rounded-lg border";
  const seg = (on: boolean) =>
    cn("inline-flex h-11 items-center rounded-md px-4 text-sm font-medium", on ? "bg-background shadow-sm" : "text-muted-foreground");
  const c = grid.counts;

  return (
    <>
      {header}
      {/* Ringkasan J1 di bawah judul: kalimat status bayar, lalu alasan pilihan kolom. */}
      <div data-tour="schedule-summary" className="text-muted-foreground -mt-4 space-y-1 text-sm">
        {c.total > 0 ? <p>{countsText(c, labels.counts)}</p> : null}
        {/* Kalimat kolom hanya di tampilan bawaan mode, karena tampilan lain memakai kolom berbeda. */}
        {view === defaultView ? <p>{t(`columnHint.${mode}`)}</p> : null}
      </div>

      <div data-tour="schedule-range" className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("view")} className="bg-muted inline-flex rounded-lg p-0.5">
          <Link href={href({ view: "hari" })} aria-current={view === "hari" ? "true" : undefined} className={seg(view === "hari")}>
            {t("viewDay")}
          </Link>
          <Link href={href({ view: "minggu" })} aria-current={view === "minggu" ? "true" : undefined} className={seg(view === "minggu")}>
            {t("viewWeek")}
          </Link>
        </div>
        <Link
          href={href({ date: shiftDateISO(dateISO, -step) })}
          aria-label={view === "minggu" ? t("prevWeek") : t("prevDay")}
          className={navBtn}
        >
          <ChevronLeft className="size-4" />
        </Link>
        <span className="min-w-40 text-center font-semibold">{dateLabel}</span>
        <Link
          href={href({ date: shiftDateISO(dateISO, step) })}
          aria-label={view === "minggu" ? t("nextWeek") : t("nextDay")}
          className={navBtn}
        >
          <ChevronRight className="size-4" />
        </Link>
        <Link href={href({ date: todayISO })} className="inline-flex h-11 items-center rounded-lg border px-3 text-sm">
          {t("today")}
        </Link>
      </div>

      <div data-tour="schedule-filters">
        {/* key={q}: lihat catatan di bookings-filters.tsx. */}
        <BookingsFilters
          key={rawQ}
          q={rawQ}
          bayar={bayar}
          counts={{
            ALL: c.total,
            LUNAS: c.lunas,
            DP: c.dp,
            BELUM_BAYAR: c.belum,
            PERMINTAAN: c.permintaan,
          }}
        />
      </div>
      {searchMessage ? (
        <p role="alert" className="text-muted-foreground -mt-3 text-sm">
          {searchMessage}
        </p>
      ) : null}

      <ScheduleLegend tour="schedule-legend" />

      <div className={selected ? "lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-6" : undefined}>
        {c.total === 0 ? (
          <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed p-8">
            <strong>{t("emptyTitle")}</strong>
            <span className="text-muted-foreground text-sm">
              {t("emptyHint")}
            </span>
            <Link
              href={ROUTES.newBooking}
              className="bg-primary text-primary-foreground inline-flex h-11 items-center rounded-lg px-4 text-sm font-medium"
            >
              {t("manual")}
            </Link>
          </div>
        ) : !visible ? (
          <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed p-8">
            <strong>{t("noPayTitle")}</strong>
            <span className="text-muted-foreground text-sm">{t("noPayHint")}</span>
            <Link href={href({ bayar: null })} className="inline-flex h-11 items-center rounded-lg border px-4 text-sm font-medium">
              {t("clearFilter")}
            </Link>
          </div>
        ) : (
          <div className="min-w-0">
            <div className="hidden md:block">
              <ScheduleView
                grid={grid}
                rowMinutes={rowMinutes}
                hrefBase={hrefBase}
                addHref={addHref}
                selectedId={selected?.id ?? null}
                tour="schedule-grid"
              />
            </div>
            <div className="md:hidden">
              <ScheduleList grid={grid} hrefBase={hrefBase} selectedId={selected?.id ?? null} tour="schedule-list" />
            </div>
          </div>
        )}
        {selected ? (
          <BookingDetailShell closeHref={hrefBase}>
            <BookingDetailPanel
              key={selected.id}
              booking={selected}
              nowMs={nowMs}
              username={merchant.username}
              notifications={notifications}
              origin={origin}
              courts={serviceCourts}
              labels={{ markPaid: t("markRestPaid") }}
              actions={{
                cancel: cancelBooking,
                decide: decideRequest,
                markPaid: markPaidOnSite,
                attend: markAttendance,
                reschedule: rescheduleBooking,
              }}
            />
          </BookingDetailShell>
        ) : null}
      </div>
    </>
  );
}
