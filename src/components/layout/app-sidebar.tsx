"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  CalendarClock,
  CalendarRange,
  CreditCard,
  ExternalLink,
  Globe,
  LandPlot,
  LayoutGrid,
  LayoutList,
  MonitorPlay,
  Link2,
  Megaphone,
  Palette,
  Settings,
  Sparkles,
  Sun,
  Target,
  Users,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";

import { MarkyMark } from "@/components/brand/marky-mark";
import { Badge } from "@/components/ui/badge";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { ROUTES } from "@/lib/routes";
import type { SubscriptionTier } from "@/types/database";

import { ActionBadge } from "./mobile-nav";
import { NavUser } from "./nav-user";

const NAV_GROUPS = [
  {
    key: "main",
    items: [
      { title: "today", href: ROUTES.dashboard, icon: Sun, exact: true, tour: "nav-today" },
      { title: "bookings", href: ROUTES.bookings, icon: LayoutList, badge: true, tour: "nav-bookings" },
      { title: "schedule", href: ROUTES.schedule, icon: CalendarRange, tour: "nav-schedule" },
      { title: "analytics", href: ROUTES.analytics, icon: BarChart3 },
    ],
  },
  {
    key: "setup",
    items: [
      { title: "services", href: ROUTES.services, icon: Sparkles },
      { title: "hours", href: ROUTES.availability, icon: CalendarClock },
      { title: "floorPlan", href: ROUTES.floorPlan, icon: LayoutGrid },
      { title: "tableOrders", href: ROUTES.tableOrders, icon: UtensilsCrossed },
      { title: "staff", href: ROUTES.staff, icon: Users },
      { title: "payments", href: ROUTES.payments, icon: Wallet },
    ],
  },
  {
    key: "page",
    items: [
      { title: "appearance", href: ROUTES.appearance, icon: Palette },
      { title: "links", href: ROUTES.links, icon: Link2 },
      { title: "promo", href: ROUTES.promoBanners, icon: Megaphone },
      { title: "ads", href: ROUTES.ads, icon: Target },
      { title: "domain", href: ROUTES.domain, icon: Globe },
    ],
  },
  {
    key: "account",
    items: [
      { title: "billing", href: ROUTES.billing, icon: CreditCard },
      { title: "settings", href: ROUTES.settings, icon: Settings },
    ],
  },
] as const;

const COURT_NAV_ITEM = { title: "courts", href: ROUTES.courts, icon: LandPlot, tour: "nav-courts" } as const;

const DEMO_NAV_ITEM = { title: "demo", href: ROUTES.demoAccounts, icon: MonitorPlay } as const;

const TIER_LABEL: Record<SubscriptionTier, string> = {
  STARTER: "Starter",
  PRO: "Pro",
  STUDIO: "Studio",
};

export function AppSidebar({
  merchant,
  actionCount,
  showCourts = false,
  showDemoAccounts = false,
}: {
  actionCount: number | null;
  /** Merchant punya layanan sewa atau lapangan. */
  showCourts?: boolean;
  /** Pemilik demo (`demo_role = 'OWNER'`). */
  showDemoAccounts?: boolean;
  merchant: {
    username: string;
    fullName: string;
    email: string;
    avatarUrl: string | null;
    tier: SubscriptionTier;
  };
}) {
  const t = useTranslations("shell.nav");
  const ts = useTranslations("shell.starterCard");
  const pathname = usePathname();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg">
              <Link href={ROUTES.dashboard}>
                <div className="bg-primary text-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg text-sm font-semibold">
                  <MarkyMark className="size-5" />
                </div>
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate font-semibold">Marky</span> {/* i18n-ignore */}
                  <span className="text-muted-foreground truncate text-xs">
                    {TIER_LABEL[merchant.tier]}
                  </span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.key}>
            {group.key !== "main" ? <SidebarGroupLabel>{t(`groups.${group.key}`)}</SidebarGroupLabel> : null}
            <SidebarGroupContent>
              <SidebarMenu>
                {(group.key === "main" && showCourts
                  ? [...group.items.slice(0, 3), COURT_NAV_ITEM, ...group.items.slice(3)]
                  : group.key === "account" && showDemoAccounts
                    ? [...group.items, DEMO_NAV_ITEM]
                    : group.items
                ).map((item) => {
                  const active =
                    "exact" in item
                      ? pathname === item.href
                      : pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={t(item.title)}
                      data-tour={"tour" in item ? item.tour : undefined}
                      className="max-md:h-11"
                    >
                      <Link href={item.href}>
                        <item.icon />
                        <span>{t(item.title)}</span>
                      </Link>
                    </SidebarMenuButton>
                    {"badge" in item ? (
                      <ActionBadge count={actionCount} className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 group-data-[collapsible=icon]:hidden" />
                    ) : null}
                  </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}

        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild tooltip={t("viewPage")} data-tour="page-link">
                  <a
                    href={ROUTES.merchantPage(merchant.username)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink />
                    <span className="truncate">/{merchant.username}</span>
                  </a>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        {merchant.tier === "STARTER" ? (
          <div className="group-data-[collapsible=icon]:hidden">
            <Link
              href={ROUTES.billing}
              className="bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent/80 flex flex-col gap-1 rounded-lg p-3 text-xs transition-colors"
            >
              <Badge variant="secondary" className="w-fit">
                {ts("badge")}
              </Badge>
              <span className="text-muted-foreground">
                {ts("text")}
              </span>
            </Link>
          </div>
        ) : null}
        <NavUser
          name={merchant.fullName}
          email={merchant.email}
          avatarUrl={merchant.avatarUrl}
        />
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
