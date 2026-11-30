# Jadwal semua usaha, status bayar, kode pesanan, dan invoice booking: rencana kerja

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Halaman Jadwal berkolom otomatis untuk semua merchant, empat status bayar yang jelas di jadwal dan daftar booking, kode booking yang menonjol dan bisa dicari, dan invoice booking A4 serta struk kasir 80/58 mm.

**Architecture:** Aturan murni (status bayar, rentang kode, pilihan kolom, isi dokumen) di `src/lib/booking/*` dan `src/lib/invoice/*`, diuji dengan tabel kasus. Kisi jadwal lapangan dijadikan komponen bersama dan dipakai `/dashboard/jadwal` dan `/dashboard/lapangan`. Invoice booking memakai tabel `invoices` yang sudah ada (kolom `booking_id` baru) dan diterbitkan oleh trigger di `bookings`.

**Tech Stack:** Next.js 16 App Router, Supabase Postgres (RLS, fungsi `security definer`), Tailwind v4, shadcn/ui, node:test lewat `tsx`.

**Spec:** `docs/superpowers/specs/2026-11-30-jadwal-umum-dan-kode-pesanan-design.md`. Papan: `docs/design/booking-flow/` J1, J2, K1, K2, K3, K4 (`JadwalUmum`, `JadwalHP`, `KodeBooking`, `PesananKode`, `InvoiceBooking`, `StrukKasir`).

## Global Constraints

- Ikuti `AGENTS.md`: UI dan komentar Indonesia, migration baru (jangan edit yang lama), `REVOKE` dan grant eksplisit, `src/types/database.ts` diperbarui, error baru berkode stabil dan tercatat di `docs/ERROR-CODES.md`, tes `99_verify.sql` bernomor berikutnya (terakhir: 90).
- DESIGN.md: dashboard monokrom; tanpa em dash, tanpa titik tengah sebagai pemisah; target sentuh 44px; status tidak dibedakan warna saja.
- Kode booking tetap `bookingCode()` di `src/lib/booking/customer-manage.ts`: `BK-` + 6 heksa pertama id, huruf besar.
- Label status bayar (persis): `Lunas`, `Tanpa biaya`, `DP Rp{dibayar}, sisa Rp{sisa}`, `Belum bayar, di tempat`, `Belum bayar, menunggu QRIS`, `Permintaan`. Nama kelompok filter: `Semua`, `Lunas`, `DP`, `Belum bayar`, `Permintaan`.
- Ringkasan jadwal (persis): `{n} booking: {a} lunas, {b} DP, {c} belum bayar, {d} permintaan`.
- Kalimat kolom (persis): lapangan `Kolom per lapangan.`; meja `Kolom per meja, karena reservasi Anda memakai mode per meja.`; staf `Kolom per staf, karena layanan Anda memakai staf.`; hari `Usaha Anda tidak membagi jadwal per staf, jadi satu minggu tampil sekaligus.`
- Nomor invoice: `{AWALAN}-{YYYYMM}-{urutan min. 4 digit}`, satu urutan per merchant per bulan bersama invoice pesanan meja (`invoice_counters`).
- Halaman `/pesanan/[token]/invoice`: tanpa pixel, `noindex`, `referrer: no-referrer`.
- Migration diterapkan ke produksi sebelum deploy.

## Review Focus

- Pencarian kode dengan huruf kecil, tanpa `BK-`, atau dengan spasi (`bk 7f3a21`) harus tetap menemukan booking. Tes di Task 1 (`codeToIdRange`).
- Dua merchant dengan booking ber-6 heksa sama: pencarian kode tidak boleh membocorkan booking merchant lain. Query selalu `.eq("merchant_id")`; tes di Task 2 memeriksa filter merchant tetap ada.
- Webhook PAID yang terkirim dua kali, atau tandai lunas setelah PAID, tidak boleh menerbitkan dua nomor. Tes di Task 5 (`99_verify.sql`).
- Booking `PENDING` yang sudah kedaluwarsa tidak boleh muncul sebagai "Belum bayar" di jadwal. Tes di Task 3 (`holdsSlot` dipakai di builder).
- Booking dibatalkan sebelum bayar: halaman invoice menolak dengan pesan, bukan error 500. Tes di Task 6 (`bookingInvoiceDoc` dan halaman mengembalikan `notFound`).

---

### Task 1: Status bayar dan kode booking (aturan murni)

**Files:**
- Create: `src/lib/booking/payment-state.ts`, `src/lib/booking/payment-state.test.ts`
- Create: `src/lib/booking/booking-code.ts`, `src/lib/booking/booking-code.test.ts`

**Interfaces:**
- Produces:
  - `type PaymentGroup = "LUNAS" | "DP" | "BELUM_BAYAR" | "PERMINTAAN"`
  - `PAYMENT_GROUP_LABEL: Record<PaymentGroup, string>` = `Lunas`, `DP`, `Belum bayar`, `Permintaan`
  - `paymentState(b: { status: BookingStatus; amountDueNow: number; amountDueOnSite: number; paidOnSiteAt: string | null }): { group: PaymentGroup; label: string; paid: number; rest: number } | null` (null untuk `CANCELLED`)
  - `paymentGroupOrFilter(group: PaymentGroup): string` (string untuk `.or()` PostgREST)
  - `codeToIdRange(input: string): { gte: string; lte: string } | null`

- [ ] **Step 1: Tes gagal** `payment-state.test.ts`, satu tabel kasus (`formatRupiah` memakai NBSP, jadi bandingkan lewat `formatRupiah`):
  - `PAID, now 100000, onSite 0` → `LUNAS`, `Lunas`, paid 100000, rest 0
  - `PAID, now 100000, onSite 50000, belum` → `DP`, `DP Rp100.000, sisa Rp50.000`, paid 100000, rest 50000
  - `PAID, now 100000, onSite 50000, paidOnSiteAt terisi` → `LUNAS`, paid 150000, rest 0
  - `CONFIRMED, now 0, onSite 90000, belum` → `BELUM_BAYAR`, `Belum bayar, di tempat`, rest 90000
  - `CONFIRMED, now 0, onSite 0` → `LUNAS`, `Tanpa biaya`
  - `CONFIRMED, onSite 90000, paidOnSiteAt terisi` → `LUNAS`, paid 90000
  - `PENDING, now 50000` → `BELUM_BAYAR`, `Belum bayar, menunggu QRIS`, paid 0, rest 50000 + onSite
  - `REQUESTED` → `PERMINTAAN`, `Permintaan`
  - `CANCELLED` → `null`
  - `paymentGroupOrFilter`: `LUNAS` → `and(status.in.(PAID,CONFIRMED),amount_due_on_site.eq.0),and(status.in.(PAID,CONFIRMED),paid_on_site_at.not.is.null)`; `DP` → `and(status.eq.PAID,amount_due_on_site.gt.0,paid_on_site_at.is.null)`; `BELUM_BAYAR` → `and(status.eq.CONFIRMED,amount_due_on_site.gt.0,paid_on_site_at.is.null),status.eq.PENDING`; `PERMINTAAN` → `status.eq.REQUESTED`
- [ ] **Step 2: Tes gagal** `booking-code.test.ts`: `BK-7F3A21`, `bk7f3a21`, `bk 7f3a21`, `7f3a21` → `{ gte: "7f3a2100-0000-0000-0000-000000000000", lte: "7f3a21ff-ffff-ffff-ffff-ffffffffffff" }`; `BK-XYZ123`, `7f3a2`, `Rina` → `null`; `codeToIdRange(bookingCode(id))` berisi `id` untuk 3 uuid acak (perbandingan string).
- [ ] **Step 3:** `npx tsx --conditions=react-server --test src/lib/booking/payment-state.test.ts src/lib/booking/booking-code.test.ts` → FAIL (modul tidak ada).
- [ ] **Step 4:** Implementasi kedua modul. `paymentState` dipakai di semua layar; jangan duplikasi aturan di tempat lain.
- [ ] **Step 5:** Jalankan lagi → PASS. Commit: `Tambah aturan status bayar dan rentang kode booking`.

### Task 2: Kisi lapangan dan daftar booking memakai status bayar dan kode

**Files:**
- Modify: `src/app/dashboard/lapangan/schedule-grid.ts` (+ test), `src/app/dashboard/lapangan/schedule-view.tsx` (legenda dan blok)
- Modify: `src/app/dashboard/bookings/page.tsx`, `bookings-list.tsx`, `bookings-table.tsx`, `booking-state.ts` (+ `booking-state.test.ts`), `booking-detail-panel.tsx`, `bookings-table.stories.tsx`, `booking-detail-panel.stories.tsx`
- Create: `src/components/booking/copy-code-button.tsx`, `src/components/booking/payment-badge.tsx`

**Interfaces:**
- Consumes: Task 1.
- Produces: `PaymentBadge({ group, label })` (lencana: Lunas hitam penuh; DP setengah terisi dengan garis; Belum bayar garis 2px putih; Permintaan putus-putus); `CopyCodeButton({ code })` (client, `navigator.clipboard`, teks `Salin` lalu `Tersalin`, tinggi 44px); `ScheduleBlock` mendapat `code: string`, `group: PaymentGroup`, `payLabel: string` menggantikan `status`/`statusLabel`/`statusLabelShort`.

- [ ] **Step 1: Tes gagal** di `schedule-grid.test.ts`: blok `CONFIRMED` dengan sisa belum dibayar punya `group: "BELUM_BAYAR"` (bukan gaya lunas); blok berisi `code` = `bookingCode(id)`; `countsText` menghasilkan kalimat ringkasan persis dari Global Constraints.
- [ ] **Step 2: Tes gagal** di `booking-state.test.ts`: `buildBookingsHref({ tab, q, page, size, bayar: "DP" })` menyertakan `bayar=DP`; `parsePaymentFilter("DP")` → `"DP"`, nilai lain → `null`.
- [ ] **Step 3:** Implementasi. Di `bookings-list.tsx`: bila `codeToIdRange(searchTerm)` tidak null, filter `.gte("id", r.gte).lte("id", r.lte)` alih-alih `ilike`; bila ada filter bayar, tambah `.or(paymentGroupOrFilter(group))`. `.eq("merchant_id")` tetap. Tabel: kolom pertama `Kode` (lencana monospace), kolom `Status` diganti `Pembayaran` (`PaymentBadge` + keterangan: `Sisa Rp… di tempat` untuk DP, `Menunggu QRIS, {n} menit lagi` untuk PENDING dari `expires_at`). Tombol filter di atas tabel (pola K1). Panel detail: kotak kode besar + `CopyCodeButton` + kalimat `Sama dengan kode di halaman pelanggan dan di invoice.`, lalu baris Total, Sudah dibayar, Sisa, Pembayaran.
- [ ] **Step 4:** Legenda lapangan memakai empat kelompok (teks papan J1). Placeholder pencarian: `Contoh: BK-7F3A21`.
- [ ] **Step 5:** `npm run test:unit` dan `npm run check` hijau. Cek di browser lokal: daftar booking, cari `bk7f3a21`, filter DP. Commit: `Tampilkan kode dan status bayar di daftar booking dan jadwal lapangan`.

### Task 3: Halaman Jadwal berkolom otomatis

**Files:**
- Create: `src/lib/booking/schedule-columns.ts` (+ test)
- Move: `src/app/dashboard/lapangan/schedule-view.tsx` → `src/components/schedule/schedule-view.tsx` (prop `hrefBase: string` menggantikan `ROUTES.courts` tetap); `schedule-grid.ts` tetap di tempat, `buildScheduleGrid` digeneralisasi
- Create: `src/components/schedule/schedule-list.tsx` (J2, tampilan di bawah `md`)
- Create: `src/app/dashboard/jadwal/page.tsx`, `src/app/dashboard/jadwal/loading.tsx`
- Modify: `src/lib/routes.ts` (`schedule: "/dashboard/jadwal"`), `src/components/layout/app-sidebar.tsx`, `src/components/layout/mobile-nav.tsx`, `src/app/dashboard/lapangan/page.tsx`, `src/lib/guide/content.ts`
- Create: migration `supabase/migrations/20261201000100_guide_schedule_page.sql` (kunci halaman panduan, salin pola `20261126001400_guide_courts_page.sql`), kasus di `99_verify.sql` bagian 91

**Interfaces:**
- Consumes: Task 1, Task 2 (`ScheduleBlock`, `PaymentBadge`).
- Produces:
  - `type ColumnMode = "court" | "table" | "staff" | "day"`
  - `pickColumnMode(i: { hasCourtService: boolean; tableMode: TableMode; activeStaffCount: number }): ColumnMode`
  - `COLUMN_HINT: Record<ColumnMode, string>` (teks persis Global Constraints)
  - `weekDays(dateISO: string): string[]` (Senin sampai Minggu, 7 tanggal)
  - `hourWindow(windows: { start_time: string; end_time: string }[]): { startHour: number; endHour: number }` (tanpa jam buka: 8 sampai 21)
  - `buildScheduleGrid(params: { columns: { id: string; name: string; note: string }[]; bookings: ScheduleBooking[]; columnOf: (b: ScheduleBooking) => string | null; startHour; endHour; rowMinutes; peak?; paymentFilter?: PaymentGroup | null; nowMs: number })`: booking dengan `columnOf` null atau id tak dikenal masuk kolom `{ id: "__lainnya", name: "Lainnya", note: "" }` yang hanya ada bila berisi; `holdsSlot` menyaring; `paymentFilter` menyembunyikan blok lain tapi hitungan ringkasan tetap dari semua.

- [ ] **Step 1: Tes gagal** `schedule-columns.test.ts`: `pickColumnMode` (court mengalahkan table dan staff; `tableMode: "TABLE"` → table; `"AREA"` dengan 3 staf → staff; 1 staf → day); `weekDays("2026-11-26")[0] === "2026-11-23"` dan panjang 7; `hourWindow([])` → 8 sampai 21; `hourWindow([{09:00,17:30},{10:00,20:00}])` → 9 sampai 20 (dibulatkan ke atas).
- [ ] **Step 2: Tes gagal** di `schedule-grid.test.ts`: kolom `__lainnya` muncul untuk booking tanpa staf dan tidak muncul bila kosong; `PENDING` kedaluwarsa tidak digambar; `paymentFilter: "DP"` hanya menyisakan blok DP tetapi ringkasan menghitung semua.
- [ ] **Step 3:** Implementasi aturan dan halaman. Data: satu query `bookings` per rentang (`gte start_datetime`, `lt` akhir rentang, `.eq("merchant_id")`, kolom `id, court_id, table_id, staff_id, customer_name, service_name, start_datetime, end_datetime, status, amount_due_now, amount_due_on_site, paid_on_site_at, expires_at`) plus sumber kolom sesuai mode. URL: `?view=hari|minggu&date=YYYY-MM-DD&bayar=...&b=<id>`. Mode `day` dan tampilan Minggu memakai kolom per tanggal. Panel detail memakai `BookingDetailPanel` (pola `lapangan/page.tsx`). Keadaan memuat, gagal, kosong sesuai J1.
- [ ] **Step 4:** Menu `Jadwal` (ikon `CalendarRange`) di grup utama untuk semua merchant, sesudah `Booking`; item lapangan lama berganti judul `Lapangan`. Panduan halaman `schedule` di `content.ts` (3 sampai 7 poin, tur dimulai ringkasan) dan target `data-tour` yang sama dengan `content.test.ts`.
- [ ] **Step 5:** `npm run test:unit`, `npm run check`, `npm run docker:test` (FAIL 0). Cek browser lokal di 1280 dan 390 px untuk satu merchant per mode. Commit: `Tambah halaman Jadwal dengan kolom otomatis`.

### Task 4: Kartu kode di halaman pelanggan

**Files:**
- Modify: `src/app/pesanan/[token]/booking-status-view.tsx`, `booking-status-view.stories.tsx`, `src/app/pesanan/[token]/page.tsx`

**Interfaces:**
- Consumes: `bookingCode`, `paymentState`, `CopyCodeButton` (warna lewat token tema, bukan nilai tetap).
- Produces: tautan `Invoice` ke `ROUTES.bookingInvoice(token)` (dibuat di Task 6; tambahkan ke `ROUTES` di sini).

- [ ] **Step 1:** Kartu kode di bawah judul sesuai K2: label `Kode booking`, kode besar, tombol Salin, kalimat `Sebutkan kode ini saat datang atau saat menghubungi {merchant}. Kode yang sama ada di invoice Anda.` Baris aksi mendapat `Invoice`. Bagian Pembayaran: dibayar, ID pembayaran (`payment_reference`), sisa di tempat.
- [ ] **Step 2:** Story baru `KodeMenonjol` untuk tema terang dan gelap. `npm run check` hijau; cek di Storybook bahwa kontras teks kartu minimal 4,5:1 di dua tema. Commit: `Tonjolkan kode booking di halaman pesanan`.

### Task 5: Invoice booking di database

**Files:**
- Create: `supabase/migrations/20261201000200_booking_invoices.sql`
- Modify: `supabase/tests/99_verify.sql` (bagian 92), `src/types/database.ts`, `docs/ERROR-CODES.md`

**Interfaces:**
- Produces:
  - Kolom `invoices.booking_id uuid null references bookings(id) on delete cascade`; `order_id` jadi nullable; `check (num_nonnulls(order_id, booking_id) = 1)`; `unique index invoices_booking_key on invoices (booking_id) where booking_id is not null`. `payment_id` null untuk invoice booking.
  - `public.next_invoice_number(p_merchant uuid) returns text` dan `public.invoice_seller(p_merchant uuid) returns jsonb`: isi disalin dari bagian invoice `settle_order_payment` (`20261130000300_table_order_engine.sql`), tanpa grant ke `anon`/`authenticated`. Fungsi pesanan meja yang lama tidak diubah.
  - `public.issue_booking_invoice(p_booking_id uuid) returns public.invoices` (`security definer`): kunci baris booking (`for update`); kembalikan invoice yang sudah ada; terbitkan bila `status = 'PAID'` atau `paid_on_site_at is not null`; selain itu kembalikan null. Bila dipanggil `authenticated` dan `auth.uid() <> merchant_id` → raise `BK103`. Grant ke `authenticated` dan `service_role`.
  - Trigger `bookings_issue_invoice` `after update of status, paid_on_site_at` saat status berubah menjadi `PAID` atau `paid_on_site_at` berubah dari null.
  - Kode baru: `BK103` (booking bukan milik Anda atau tidak ada), `BK104` (booking dibatalkan sebelum dibayar, tidak ada dokumen).

- [ ] **Step 1: Kasus gagal** di `99_verify.sql` bagian 92: constraint tepat-satu menolak baris tanpa keduanya dan dengan keduanya; update booking ke `PAID` menerbitkan satu invoice; update kedua (`paid_on_site_at`) tidak menerbitkan yang kedua; nomor booking dan pesanan meja di bulan yang sama berurutan tanpa ganda; `issue_booking_invoice` untuk booking `CONFIRMED` tanpa bayar → null; panggilan oleh merchant lain → `BK103`; `anon` tidak bisa `select` `invoices`.
- [ ] **Step 2:** `npm run docker:test` → FAIL pada bagian 92.
- [ ] **Step 3:** Tulis migration. Perbarui tipe `Invoice` (`order_id: string | null`, `booking_id: string | null`).
- [ ] **Step 4:** `npm run docker:test` → FAIL 0. `npm run test:unit` hijau. Commit: `Terbitkan invoice untuk booking yang sudah dibayar`.

### Task 6: Halaman invoice dan struk kasir

**Files:**
- Create: `src/lib/invoice/doc.ts` (+ test), `src/components/invoice/invoice-a4.tsx`, `src/components/invoice/receipt.tsx`, `src/components/invoice/print-toolbar.tsx`
- Create: `src/app/dashboard/bookings/[id]/invoice/page.tsx`, `src/app/pesanan/[token]/invoice/page.tsx`
- Modify: `src/app/dashboard/pesanan-meja/invoice/[id]/page.tsx`, `src/app/meja/status/[token]/invoice/page.tsx` (toolbar dan struk), `src/lib/routes.ts`, `booking-detail-panel.tsx` (tautan `Unduh invoice`), `src/lib/guide/content.ts`

**Interfaces:**
- Consumes: Task 1, Task 5 (`issue_booking_invoice`, tipe `Invoice`).
- Produces:
  - `type InvoiceFormat = "a4" | "80" | "58"`; `parseInvoiceFormat(raw: string | undefined): InvoiceFormat` (bawaan `a4`)
  - `type InvoiceDoc = { title: "Invoice" | "Tagihan"; number: string | null; issuedAt: string | null; code: string; stamp: "Lunas" | "DP dibayar" | "Dibatalkan" | null; seller: {...}; customer: {...}; schedule: string; resource: string | null; lines: { label: string; detail: string | null; amount: number }[]; total: number; paid: { label: string; amount: number } | null; rest: number; paymentRef: string | null; footer: string | null; statusUrl: string | null }`
  - `bookingInvoiceDoc(input: { booking; invoice: Invoice | null; seller: fallback dari pengaturan; statusUrl }): InvoiceDoc | null` (null bila `CANCELLED` dan `invoice` null)
  - `orderReceiptDoc(...)`: `InvoiceDoc` dari pesanan meja, untuk struk
  - `InvoiceA4({ doc })` (K3), `Receipt({ doc, width: 80 | 58 })` (K4), `PrintToolbar({ format, hrefFor: (f) => string })` (client: tautan format, `Cetak` dan `Unduh PDF` memanggil `window.print()`, ingat format di `localStorage` kunci `marky:invoice-format` dalam try/catch, kelas `no-print`)
  - `ROUTES.bookingInvoiceDashboard(id)` = `/dashboard/bookings/${id}/invoice`, `ROUTES.bookingInvoice(token)` = `/pesanan/${token}/invoice`

- [ ] **Step 1: Tes gagal** `doc.test.ts`: `parseInvoiceFormat("80")` → `"80"`, `"xx"` → `"a4"`; booking `CONFIRMED` belum bayar → `title: "Tagihan"`, `number: null`, `stamp: null`; booking `PAID` dengan sisa dan invoice → `title: "Invoice"`, `stamp: "DP dibayar"`, `rest` benar; booking `CANCELLED` dengan invoice → `stamp: "Dibatalkan"`; `CANCELLED` tanpa invoice → `null`; voucher muncul sebagai baris negatif; `code` = `bookingCode(id)`.
- [ ] **Step 2:** FAIL, lalu implementasi `doc.ts` sampai PASS.
- [ ] **Step 3:** Komponen dan halaman. Halaman dashboard: `requireMerchant`, muat booking `.eq("merchant_id")`, panggil `issue_booking_invoice` untuk booking yang sudah dibayar tanpa invoice (booking lama), lalu render; `null` dari doc → `notFound()`. Halaman pelanggan: cari booking lewat token (pola `/pesanan/[token]/page.tsx`, klien admin, filter `merchant_id` booking), metadata `robots: noindex` dan `referrer: no-referrer`, tanpa `PixelScripts`. CSS cetak: `@page { size: A4; margin: 12mm }`, struk `@page { size: 80mm auto; margin: 2mm }` atau `58mm auto`, `.no-print { display: none }` di `@media print`. Struk: satu kolom monospace, garis putus-putus, tanpa logo, kode satu baris `Kode BK-…`.
- [ ] **Step 4:** `npm run test:unit` dan `npm run check` hijau. Cek browser lokal: tiga format untuk booking lunas, DP, belum bayar; pratinjau cetak Chrome (`Cetak`) menyembunyikan toolbar; struk invoice pesanan meja 80 mm. Commit: `Tambah invoice booking A4 dan struk kasir`.

### Task 7: Dokumentasi dan serah terima

**Files:**
- Modify: `AGENTS.md` (Status: satu paragraf fitur ini; hapus bagian "Pekerjaan berjalan"), `docs/DECISIONS.md` (#45: kolom otomatis, status bayar, invoice booking berbagi urutan nomor, terbit lewat trigger), `docs/ERROR-CODES.md` (BK103, BK104 bila belum di Task 5), `docs/FSD.md` (rute baru)

- [ ] **Step 1:** Ubah dokumen. `graphify update .`.
- [ ] **Step 2:** `npm run test:unit`, `npm run check`, `npm run docker:test` hijau. Commit: `Dokumentasikan jadwal, status bayar, dan invoice booking`.
- [ ] **Step 3:** Rilis mengikuti pola sebelumnya: migration produksi lewat MCP dengan penjaga md5 sebelum merge, lalu PR dan merge (minta persetujuan pemilik).
