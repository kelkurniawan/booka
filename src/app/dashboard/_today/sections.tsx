import "server-only";

import { useTranslations } from "next-intl";
import { cache } from "react";

import {
  markGuideStep,
  setChecklistDismissed,
} from "@/app/dashboard/guide-actions";
import { getOnboardingState } from "@/app/dashboard/queries";
import {
  decideRequest,
  markAttendance,
} from "@/app/dashboard/bookings/actions";
import {
  BOOKING_LIST_COLUMNS,
  type BookingListItem,
  refundNotice,
} from "@/app/dashboard/bookings/booking-state";
import { Skeleton } from "@/components/ui/skeleton";
import { requireMerchant } from "@/lib/auth/session";
import { actionKind, onSiteTotals } from "@/lib/booking/dashboard";
import { buildChecklist } from "@/lib/guide/guide";
import { ROUTES } from "@/lib/routes";
import { jakartaDateISO, jakartaWallClockToUtc } from "@/lib/booking/slots";
import { createClient } from "@/lib/supabase/server";

import { ActionList } from "./action-list";
import { Agenda } from "./agenda";
import { AutoStartTour } from "./auto-start-tour";
import { GettingStarted } from "./getting-started";
import { OnSiteCard, WeekSummary } from "./side-cards";

const DAY_MS = 24 * 60 * 60 * 1000;

function LoadError({ name }: { name: "guide" | "actions" | "agenda" | "onSite" | "week" }) {
  const t = useTranslations("today.sections");
  return (
    <p
      role="alert"
      className="text-muted-foreground rounded-xl border p-4 text-sm"
    >
      {t("loadError", { name: t(`names.${name}`) })}
    </p>
  );
}

function CardSkeleton({ rows }: { rows: number }) {
  return (
    <div aria-hidden="true" className="space-y-3 rounded-xl border p-4">
      <Skeleton className="h-5 w-40" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export const ActionSkeleton = () => <CardSkeleton rows={3} />;
export const AgendaSkeleton = () => <CardSkeleton rows={4} />;
export const SideSkeleton = () => <CardSkeleton rows={2} />;
export const GettingStartedSkeleton = () => <CardSkeleton rows={3} />;

/** AutoStartTour di sini supaya tur mulai setelah kartu checklist (target di HP) ada di DOM. */
export async function GettingStartedSection() {
  const [state, { merchant }] = await Promise.all([
    getOnboardingState(),
    requireMerchant(),
  ]);
  if (!state) return <LoadError name="guide" />;
  if (state.checklistDismissedAt !== null)
    return <AutoStartTour page="today" />;
  return (
    <>
      <GettingStarted
        items={buildChecklist(state.facts, state.stepsCompleted)}
        pagePath={ROUTES.merchantPage(merchant.username)}
        onMarkStep={markGuideStep}
        onDismiss={setChecklistDismissed}
      />
      <AutoStartTour page="today" />
    </>
  );
}

const getActionRows = cache(
  async (merchantId: string): Promise<BookingListItem[] | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .rpc("bookings_in_tab", { p_tab: "ACTION" })
      .select(BOOKING_LIST_COLUMNS)
      .eq("merchant_id", merchantId)
      .order("start_datetime", { ascending: true });
    if (error) {
      console.error("bookings_in_tab(ACTION) gagal", { merchantId, error });
      return null;
    }
    return data as unknown as BookingListItem[];
  },
);

/**
 * Pembayaran yang masuk setelah booking batal atau dua kali (late_paid_at): tidak masuk tab ACTION
 * (SQL), jadi dibaca terpisah. Hanya 30 hari terakhir supaya daftar tidak menumpuk selamanya.
 */
const getRefundRows = cache(
  async (merchantId: string): Promise<BookingListItem[]> => {
    const supabase = await createClient();
    const since = new Date(Date.now() - 30 * DAY_MS).toISOString();
    const { data, error } = await supabase
      .from("bookings")
      .select(BOOKING_LIST_COLUMNS)
      .eq("merchant_id", merchantId)
      .gte("late_paid_at", since)
      .order("late_paid_at", { ascending: false })
      .limit(20);
    if (error) {
      console.error("daftar kembalikan dana gagal", { merchantId, error });
      return [];
    }
    return data as unknown as BookingListItem[];
  },
);

/** Satu query untuk Agenda dan OnSiteCard; hari = kalender Asia/Jakarta. */
const getTodayRows = cache(
  async (merchantId: string): Promise<BookingListItem[] | null> => {
    const now = new Date();
    const todayISO = jakartaDateISO(now);
    const tomorrowISO = jakartaDateISO(new Date(now.getTime() + DAY_MS));
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("bookings")
      .select(BOOKING_LIST_COLUMNS)
      .eq("merchant_id", merchantId)
      .in("status", ["PAID", "CONFIRMED"])
      .gte(
        "start_datetime",
        jakartaWallClockToUtc(todayISO, "00:00").toISOString(),
      )
      .lt(
        "start_datetime",
        jakartaWallClockToUtc(tomorrowISO, "00:00").toISOString(),
      )
      .order("start_datetime", { ascending: true });
    if (error) {
      console.error("agenda hari ini gagal", { merchantId, error });
      return null;
    }
    return data as unknown as BookingListItem[];
  },
);

export async function ActionSection() {
  const { user } = await requireMerchant();
  const [rows, refundRows] = await Promise.all([getActionRows(user.id), getRefundRows(user.id)]);
  if (!rows) return <LoadError name="actions" />;
  const isPast = (b: BookingListItem) => actionKind(b) === "ATTENDANCE";
  const inTab = new Set(rows.map((b) => b.id));
  const refunds = refundRows.filter((r) => refundNotice(r) && !inTab.has(r.id));
  return (
    <ActionList
      items={rows.filter((b) => !isPast(b)).slice(0, 5)}
      refunds={refunds}
      total={rows.length + refunds.length}
      pastUnmarked={rows.filter(isPast).length}
      onDecide={decideRequest}
    />
  );
}

export async function AgendaSection() {
  const nowMs = new Date().getTime();
  const { user } = await requireMerchant();
  const rows = await getTodayRows(user.id);
  if (!rows) return <LoadError name="agenda" />;
  return <Agenda rows={rows} nowMs={nowMs} onAttend={markAttendance} />;
}

export async function OnSiteSection() {
  const { user } = await requireMerchant();
  const rows = await getTodayRows(user.id);
  if (!rows) return <LoadError name="onSite" />;
  return <OnSiteCard totals={onSiteTotals(rows)} />;
}

export async function WeekSection() {
  const { user } = await requireMerchant();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("dashboard_week_summary");
  const row = data?.[0];
  if (error)
    console.error("dashboard_week_summary gagal", {
      merchantId: user.id,
      error,
    });
  else if (!row)
    console.error("dashboard_week_summary tanpa baris", {
      merchantId: user.id,
    });
  if (error || !row) {
    return <LoadError name="week" />;
  }
  return (
    <WeekSummary
      summary={{
        bookings: row.bookings,
        online_revenue: Number(row.online_revenue),
        on_site_revenue: Number(row.on_site_revenue),
        no_show: row.no_show,
        attendance_marked: row.attendance_marked,
      }}
    />
  );
}
