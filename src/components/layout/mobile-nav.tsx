"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarRange, Ellipsis, LayoutList, Plus, Sun, type LucideIcon } from "lucide-react";

import { useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/lib/routes";

/** Lingkaran hitam jumlah booking yang perlu tindakan. Hilang bila 0 atau null. */
export function ActionBadge({
  count,
  className,
}: {
  count: number | null;
  className?: string;
}) {
  const t = useTranslations("shell.nav");
  if (!count) return null;
  return (
    <span
      className={cn(
        "bg-primary text-primary-foreground inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] leading-none font-medium tabular-nums",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
      <span className="sr-only">{` ${t("needsAction")}`}</span>
    </span>
  );
}

const ITEM =
  "relative flex min-h-12 flex-col items-center justify-center gap-0.5 text-[11px] focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset";

function NavLink({
  href,
  label,
  icon: Icon,
  active,
  badge,
  tour,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge?: React.ReactNode;
  tour?: string;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      data-tour={tour}
      className={cn(ITEM, active ? "text-foreground font-semibold" : "text-muted-foreground")}
    >
      <span className="relative">
        <Icon className="size-5" />
        {badge}
      </span>
      {label}
    </Link>
  );
}

export function MobileNav({ actionCount }: { actionCount: number | null }) {
  const t = useTranslations("shell.nav");
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const onBookings =
    pathname === ROUTES.bookings || (pathname.startsWith(`${ROUTES.bookings}/`) && pathname !== ROUTES.newBooking);

  return (
    <nav
      aria-label={t("main")}
      data-print="hidden"
      className="bg-background fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {/* Papan J2: Hari ini, Jadwal, Booking, Lainnya. Halaman dan Lapangan lewat Lainnya. */}
      <NavLink href={ROUTES.dashboard} label={t("today")} icon={Sun} active={pathname === ROUTES.dashboard} tour="nav-today" />
      <NavLink
        href={ROUTES.schedule}
        label={t("schedule")}
        icon={CalendarRange}
        active={pathname === ROUTES.schedule}
        tour="nav-schedule-mobile"
      />
      <div className="flex items-center justify-center">
        <Link
          href={ROUTES.newBooking}
          aria-label={t("addBooking")}
          aria-current={pathname === ROUTES.newBooking ? "page" : undefined}
          data-tour="new-booking"
          className="bg-primary text-primary-foreground focus-visible:ring-ring focus-visible:ring-offset-background -mt-4 flex size-12 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <Plus className="size-6" />
        </Link>
      </div>
      <NavLink
        href={ROUTES.bookings}
        label={t("bookings")}
        icon={LayoutList}
        active={onBookings}
        tour="nav-bookings"
        badge={<ActionBadge count={actionCount} className="absolute -top-1.5 -right-2.5" />}
      />
      <button
        type="button"
        onClick={() => setOpenMobile(true)}
        className={cn(ITEM, "text-muted-foreground")}
      >
        <Ellipsis className="size-5" />
        {t("more")}
      </button>
    </nav>
  );
}
