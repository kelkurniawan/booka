// Struktur panduan merchant: satu entri per halaman dashboard (jumlah poin, ada tidaknya catatan,
// urutan langkah tur dan sorotannya) plus tautan checklist. Semua teks ada di katalog namespace
// `guide` (messages/<locale>/guide.json), kuncinya diturunkan dari struktur ini oleh guideFor() dan
// checklistCopy(). Setiap kalimat harus cocok dengan halamannya. Saat sebuah halaman berubah, cek
// komentar "Sumber" di entrinya dan perbarui teksnya di keempat bahasa.

import type { useTranslations } from "next-intl";

import { ROUTES } from "@/lib/routes";

import type { ChecklistStepKey, GuidePage, TourStep, TourTarget, TourViewport } from "./guide";
import type { GuidePageKey } from "@/types/database";

/** Penerjemah namespace `guide`: dari getTranslations (server), useTranslations (klien), atau createTranslator (tes). */
export type GuideT = ReturnType<typeof useTranslations<"guide">>;

type TourShape = { target: TourTarget | null; viewport?: TourViewport };

/** Langkah tur: sorotan (null = ringkasan tanpa sorotan) dan viewport yang boleh menampilkannya. */
const step = (target: TourTarget | null, viewport?: TourViewport): TourShape =>
  viewport ? { target, viewport } : { target };

export type GuideStructure = { points: number; note?: true; tour: TourShape[] };

export const GUIDE_STRUCTURE: Record<GuidePageKey, GuideStructure> = {
  // Sumber: src/app/dashboard/page.tsx, src/app/dashboard/_today/*
  today: {
    points: 6,
    tour: [step("getting-started", "mobile"), step("page-link", "desktop"), step("nav-today", "desktop"), step("nav-bookings"), step("new-booking"), step("page-guide")],
  },

  // Sumber: src/app/dashboard/bookings/page.tsx, booking-tabs.tsx, bookings-filters.tsx, booking-detail-panel.tsx, baru/*
  bookings: {
    points: 7,
    tour: [step(null), step("booking-tabs"), step("booking-search"), step("new-booking")],
  },

  // Sumber: src/app/dashboard/jadwal/*, src/components/schedule/*, src/lib/booking/schedule-columns.ts
  schedule: {
    points: 6,
    note: true,
    tour: [step(null), step("schedule-summary"), step("nav-schedule", "desktop"), step("nav-schedule-mobile", "mobile"), step("schedule-range"), step("schedule-filters"), step("schedule-legend"), step("schedule-grid", "desktop"), step("schedule-list", "mobile")],
  },

  // Sumber: src/app/dashboard/analitik/page.tsx, sections.tsx, controls.tsx, src/components/analytics/*
  analytics: {
    points: 6,
    note: true,
    tour: [step(null), step("analytics-controls"), step("analytics-summary"), step("analytics-revenue"), step("analytics-services")],
  },

  // Sumber: src/app/dashboard/services/*
  services: {
    points: 6,
    note: true,
    tour: [step(null), step("service-add"), step("service-list")],
  },

  // Sumber: src/app/dashboard/availability/*
  availability: {
    points: 4,
    tour: [step(null), step("hours-days")],
  },

  // Sumber: src/app/dashboard/pesanan-meja/*
  table_orders: {
    points: 6,
    tour: [step(null), step("table-orders-tabs")],
  },

  // Sumber: src/app/dashboard/denah/page.tsx, capacity-settings-form.tsx, floor-plan-editor.tsx
  floor_plan: {
    points: 6,
    tour: [step(null), step("dining-capacity"), step("dining-editor")],
  },

  // Sumber: src/app/dashboard/staf/page.tsx, staff-manager.tsx, staff-profile-dialog.tsx
  staff: {
    points: 5,
    note: true,
    tour: [step(null), step("staff-list")],
  },

  // Sumber: src/app/dashboard/payments/*
  payments: {
    points: 7,
    tour: [step(null), step("payment-providers"), step("payment-methods")],
  },

  // Sumber: src/app/dashboard/halaman/*, src/lib/plans.ts
  appearance: {
    points: 7,
    note: true,
    tour: [step(null), step("appearance-editor"), step("appearance-preview")],
  },

  // Sumber: src/app/dashboard/promosi/*, src/lib/promo/banner.ts
  promo: {
    points: 7,
    note: true,
    tour: [step(null), step("promo-tabs")],
  },

  // Sumber: src/app/dashboard/domain/*
  domain: {
    points: 5,
    note: true,
    tour: [step(null), step("domain-form")],
  },

  // Sumber: src/app/dashboard/demo/* (hanya akun pemilik demo)
  demo: {
    points: 4,
    note: true,
    tour: [step(null), step("demo-accounts")],
  },

  // Sumber: src/app/dashboard/tautan/*
  links: {
    points: 5,
    tour: [step(null), step("links-editor")],
  },

  // Sumber: src/app/dashboard/iklan/*
  ads: {
    points: 5,
    tour: [step(null), step("ads-tabs")],
  },

  // Sumber: src/app/dashboard/lapangan/*, src/components/schedule/schedule-view.tsx
  courts: {
    points: 6,
    note: true,
    tour: [step(null), step("nav-courts", "desktop"), step("court-tabs"), step("court-date-nav"), step("court-grid"), step("court-legend"), step("court-add-manual"), step("court-list"), step("court-profile"), step("court-photos"), step("court-venue")],
  },

  // Sumber: src/app/dashboard/billing/page.tsx, src/lib/plans.ts
  billing: {
    points: 4,
    tour: [step(null), step("billing-plans")],
  },

  // Sumber: src/app/dashboard/settings/*
  settings: {
    points: 7,
    note: true,
    tour: [step(null), step("settings-profile"), step("settings-booking"), step("settings-customer"), step("settings-reminders"), step("settings-language"), step("settings-account")],
  },
};

/** Tautan tombol checklist; null berarti tombolnya punya aksi sendiri (salin tautan, buka halaman publik). */
export const CHECKLIST_LINKS: Record<ChecklistStepKey, string | null> = {
  SERVICE: ROUTES.services,
  HOURS: ROUTES.availability,
  PAYMENT: ROUTES.payments,
  PAGE: ROUTES.appearance,
  SHARE: null,
  BOOKING: null,
};

/** Nama kunci katalog untuk sebuah halaman: floor_plan menjadi floorPlan. */
export const guideKeyName = (page: GuidePageKey): string =>
  page.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

// Kunci katalog dirakit dari struktur, jadi tipe kunci t() tidak bisa memeriksanya; tesnya yang menjaga.
const lookup = (t: GuideT) => t as unknown as (key: string) => string;

export function guideFor(page: GuidePageKey, t: GuideT): GuidePage {
  const s = GUIDE_STRUCTURE[page];
  const text = lookup(t);
  const base = `pages.${guideKeyName(page)}`;
  return {
    title: text(`${base}.title`),
    summary: text(`${base}.summary`),
    points: Array.from({ length: s.points }, (_, i) => ({
      term: text(`${base}.points.${i + 1}.term`),
      text: text(`${base}.points.${i + 1}.text`),
    })),
    note: s.note ? text(`${base}.note`) : null,
    video: null,
    tour: s.tour.map((shape, i): TourStep => ({
      ...shape,
      title: text(`${base}.tour.${i + 1}.title`),
      body: text(`${base}.tour.${i + 1}.body`),
    })),
  };
}

export type ChecklistCopy = { title: string; body: string; ctaLabel: string; ctaHref: string | null };

export function checklistCopy(key: ChecklistStepKey, t: GuideT): ChecklistCopy {
  const text = lookup(t);
  const base = `checklist.${key.toLowerCase()}`;
  return {
    title: text(`${base}.title`),
    body: text(`${base}.body`),
    ctaLabel: text(`${base}.cta`),
    ctaHref: CHECKLIST_LINKS[key],
  };
}
