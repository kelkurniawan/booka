import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { validationText } from "@/lib/i18n-errors";
import Link from "next/link";
import { Suspense } from "react";

import { requireMerchant } from "@/lib/auth/session";
import { PageHeader } from "@/components/layout/page-header";
import { TableSkeleton } from "@/components/ui/skeletons";
import { parseTab } from "@/lib/booking/dashboard";
import { ROUTES } from "@/lib/routes";
import { bookingSearchSchema } from "@/lib/validations/booking";

import { getTabCounts } from "../queries";
import { cancelBooking, decideRequest, markAttendance, markPaidOnSite, rescheduleBooking } from "./actions";
import { BookingDetailPanel } from "./booking-detail-panel";
import { BookingDetailShell } from "./booking-detail-shell";
import {
  buildBookingsHref,
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  OWED_FILTER,
  parseBookingsPayFilter,
} from "./booking-state";
import { loadNotifications, loadPaymentCounts, loadOrigin, loadSelectedBooking, loadServiceCourts } from "./loaders";
import { BookingTabs } from "./booking-tabs";
import { BookingsFilters } from "./bookings-filters";
import { BookingsList } from "./bookings-list";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("bookings");
  return { title: t("page.title") };
}

/**
 * Shell halaman Booking. Yang di-`await` di sini hanya query kecil (jumlah
 * badge tab dan booking terpilih, paralel); daftar yang dipaginasi
 * (BookingsList) adalah komponen async yang dibungkus <Suspense>, jadi
 * header + tab + pencarian langsung tampil.
 *
 * `key` pada <Suspense> pembungkus BookingsList SENGAJA berubah tiap kali
 * status/pencarian/halaman/ukuran halaman berubah -- itu yang membuat React
 * me-remount boundary-nya (menampilkan TableSkeleton lagi) tiap kali
 * kombinasi filter/paginasi berubah, TANPA ikut membuat tab dan pencarian di
 * atasnya berkedip (boundary-nya terpisah).
 */
export default async function BookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; page?: string; size?: string; b?: string; bayar?: string }>;
}) {
  const t = await getTranslations("bookings");
  const rawParams = await searchParams;
  const { user, merchant } = await requireMerchant();

  // Tab tak dikenal jatuh ke "Akan datang".
  const tab = parseTab(rawParams.tab);

  // Pencarian yang gagal validasi (kepanjangan, atau mengandung karakter
  // yang berarti khusus di filter PostgREST) diperlakukan sebagai "tanpa
  // filter pencarian" UNTUK QUERY-nya (bukan error yang menghentikan
  // halaman) -- konsisten dengan penanganan `status` di atas. Nilai
  // mentahnya (rawParams.q) tetap diteruskan ke BookingsFilters supaya
  // kotak pencariannya tetap menampilkan apa yang diketik merchant. Tapi
  // beda dari status: kegagalan ini TETAP diberi tahu ke merchant lewat
  // `searchError` di bawah (dirender di atas tabel) -- soalnya trigger-nya
  // bukan cuma percobaan iseng, melainkan hal wajar seperti nama pelanggan
  // yang mengandung tanda titik ("Ayu S. Lestari"). Tanpa notice ini,
  // tabelnya diam-diam menampilkan daftar TIDAK terfilter padahal kotak
  // pencarian masih menunjukkan kata kunci yang diketik -- terlihat seperti
  // pencarian jalan padahal tidak.
  const rawQ = rawParams.q ?? "";
  const searchParsed = rawQ ? bookingSearchSchema.safeParse(rawQ) : null;
  const searchTerm = searchParsed?.success ? searchParsed.data : "";
  const searchError =
    searchParsed && !searchParsed.success
      ? validationText(await getTranslations("validation"), searchParsed.error.issues[0]?.message ?? "", t("page.searchInvalid"))
      : null;

  const bayar = parseBookingsPayFilter(rawParams.bayar);

  const pageParam = Number(rawParams.page);
  const page = Number.isFinite(pageParam) && pageParam >= 1 ? Math.floor(pageParam) : 1;

  // Ukuran halaman tak dikenal (bukan 10/20/50) diperlakukan sama seperti
  // `status` tak dikenal: diam-diam jatuh ke default, bukan error.
  const sizeParam = Number(rawParams.size);
  const pageSize = (PAGE_SIZE_OPTIONS as readonly number[]).includes(sizeParam)
    ? sizeParam
    : DEFAULT_PAGE_SIZE;

  const [counts, selected, payCounts] = await Promise.all([
    getTabCounts(),
    loadSelectedBooking(rawParams.b, user.id),
    loadPaymentCounts(tab, searchTerm, user.id),
  ]);
  const [notifications, origin, serviceCourts] = selected
    ? await Promise.all([
        loadNotifications(selected.id, user.id),
        loadOrigin(selected.id, user.id),
        selected.court_id ? loadServiceCourts(selected.service_id, user.id) : Promise.resolve([]),
      ])
    : [null, null, []];
  const nowMs = new Date().getTime();
  const closeHref = buildBookingsHref({ tab, q: searchTerm, bayar, page, size: pageSize });

  return (
    <>
      <PageHeader
        title={t("page.title")}
        action={
          <Link
            href={ROUTES.newBooking}
            className="bg-primary text-primary-foreground hidden h-11 items-center rounded-lg px-4 text-sm font-medium md:inline-flex"
          >
            {t("page.manual")}
          </Link>
        }
      />

      <BookingTabs active={bayar === OWED_FILTER ? null : tab} counts={counts} q={searchTerm} size={pageSize} bayar={bayar} />

      {/* key={q}: lihat catatan di bookings-filters.tsx. */}
      <BookingsFilters key={rawParams.q ?? ""} q={rawParams.q ?? ""} bayar={bayar} counts={payCounts} withOwed />

      {searchError ? (
        <p className="text-muted-foreground text-sm" role="alert">
          {searchError}
        </p>
      ) : null}

      <div className={selected ? "lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-6" : undefined}>
        <Suspense
          key={`${tab}|${searchTerm}|${bayar}|${page}|${pageSize}`}
          fallback={<TableSkeleton rows={pageSize} columns={5} firstColumnTwoLine />}
        >
          <BookingsList
            tab={tab}
            searchTerm={searchTerm}
            page={page}
            pageSize={pageSize}
            selectedId={selected?.id ?? null}
            bayar={bayar}
          />
        </Suspense>

        {selected ? (
          <BookingDetailShell closeHref={closeHref}>
            <BookingDetailPanel
              key={selected.id}
              booking={selected}
              nowMs={nowMs}
              username={merchant.username}
              notifications={notifications}
              origin={origin}
              courts={serviceCourts}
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
