# Analitik lengkap "Sunkist": rencana kerja

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Halaman `/dashboard/analitik` baru yang menampilkan semua metrik di spek, dihitung di database, dengan grafik Recharts berpalet Sunkist, desktop dan HP, plus unduh CSV.

**Architecture:** Delapan RPC `security definer` (terlingkup `auth.uid()`) mengembalikan `jsonb` per bagian halaman. Loader TS per bagian memetakan error ke kode stabil. Server Component merender tiap bagian dalam Suspense dan batas error sendiri; komponen grafik client di `src/components/analytics/`. Aturan murni (format, ambang sampel, kategori batal, parameter URL) di `src/lib/analytics/` dengan tes tabel kasus.

**Tech Stack:** Next.js 16 App Router, Supabase Postgres, Recharts 3 (versi pasti, terbit lebih dari dua minggu lalu, kompatibel React 19.2), Tailwind v4, node:test lewat `tsx`, Storybook.

**Spec:** `docs/superpowers/specs/2026-12-01-analitik-sunkist-design.md`. Papan: `docs/design/analitik/` (`Main`, `Hp`, `Kosong`, `Palet`), kanvas https://claude.ai/artifact/S1upmXzo6thKVpuk6vove9.

## Global Constraints

- `AGENTS.md` mengikat: migration baru saja; fungsi baru `revoke execute ... from public, anon` lalu `grant execute ... to authenticated`; `set search_path = ''`; parameter RPC baru ber-default null; `src/types/database.ts` (`type`, bukan `interface`); tes `99_verify.sql` bagian 93 dan 94 (terakhir 92); error dipetakan, dicatat di `docs/ERROR-CODES.md`; UI dan komentar Indonesia; tanpa em dash dan tanpa titik tengah sebagai pemisah; target sentuh 44px.
- Zona waktu `Asia/Jakarta` untuk hari, minggu (mulai Senin), bulan, hari dalam minggu (Senin = 1 sampai Minggu = 7), dan jam.
- Periode: `[from, to)`, `to` = awal hari besok Jakarta; preset 7, 30, 90, 365 hari. Ember: 7 dan 30 = `day`, 90 = `week`, 365 = `month`. Periode sebelumnya = `[from - (to - from), from)`.
- "Memegang slot" di SQL = `status <> 'CANCELLED' and not (status = 'PENDING' and expires_at < now())` (cermin `holdsSlot`).
- Definisi metrik persis seperti spek bagian "Isi halaman dan definisi metrik" dan "Keputusan builder check".
- Ambang sampel: penyebut < 10 → persentase dan perubahan diganti teks `Data belum cukup`.
- Palet (terang / gelap): `--chart-1` `#F26A1B` / `#FF8A47`, `--chart-2` `#FFB020` / `#FFC24D`, `--chart-3` `#D6336C` / `#F06A95`, `--chart-4` `#5B2A55` / `#B678AD`, `--chart-5` `#FCD9A0` / `#6B4A1D`, `--chart-6` `#1C7C8C` / `#4FB3C2`; naik/turun baik `#0f6b78`, buruk `#b42350` (versi gelap lulus 4,5:1 di `#0a0a0a`); periode sebelumnya garis putus-putus abu tua; skala panas `#fdf3e7`, `--chart-5`, `--chart-2`, `--chart-1`, `--chart-4`. Hanya grafik berwarna; kerangka tetap monokrom.
- Gating: halaman dan route CSV hanya untuk `subscription_tier = 'STUDIO'` (pola `page.tsx:60` sekarang); RPC tidak memeriksa tier.
- Kode error baru: `BK105` di SQL ("Rentang analitik tidak valid"); kode app `ANALYTICS_RANGE_INVALID` (400) dan `ANALYTICS_LOAD_FAILED` (500, "Bagian ini gagal dimuat."); route CSV memakai kode tak-terautentikasi dan tier yang sudah ada di `docs/ERROR-CODES.md` bila ada, kalau tidak `ANALYTICS_TIER_REQUIRED` (403).
- Migration diterapkan ke produksi sebelum deploy (bukan bagian rencana ini; butuh persetujuan pemilik).

## Review Focus

- Booking jam 23.30 WIB di hari terakhir periode masuk hari itu, bukan hari berikutnya (geser UTC). Tes di Task 2 (`t93` batas hari) dan Task 3 (jam ramai jam 23).
- Merchant tanpa data sama sekali: setiap RPC mengembalikan nol dan larik kosong, bukan null atau error; halaman menampilkan keadaan usaha baru. Tes di Task 2/3 (merchant C kosong) dan Task 6 (seam halaman).
- `p_service_id` milik merchant lain: hasil nol, tidak bocor, tidak error. Tes di Task 2.
- Booking dibayar lalu dibatalkan: masuk uang masuk dan statistik batal, tidak masuk terkonfirmasi. Tes di Task 2.
- Penyebut 0 atau < 10: tidak ada `NaN`, `Infinity`, atau persen menyesatkan. Tes di Task 1 (`rate`, `sampleGate`).

---

### Task 1: Palet, dependensi, dan aturan murni

**Files:**
- Modify: `src/app/globals.css` (token `--chart-1..6`, `--trend-good`, `--trend-bad`, terang dan gelap, plus alias `--color-chart-6`, `--color-trend-*`), `DESIGN.md` (bagian dashboard: grafik boleh berpalet Sunkist, kerangka tetap monokrom), `package.json` (Recharts versi pasti)
- Create: `src/lib/analytics/format.ts` (+ `format.test.ts`), `src/lib/analytics/params.ts` (+ `params.test.ts`), `src/lib/analytics/cancel.ts` (+ `cancel.test.ts`)

**Interfaces:**
- Produces:
  - `rpShort(n: number): string` → `Rp18,4 jt`, `Rp340 rb`, `Rp900`; `rpFull(n)` memakai `formatRupiah` yang ada
  - `rate(part: number, whole: number): number | null` (null bila `whole <= 0`)
  - `sampleGate(whole: number): boolean` (true bila `whole >= 10`)
  - `pctText(r: number | null, whole: number): string` → `6,3%` atau `Data belum cukup`
  - `type Trend = { text: string; tone: "good" | "bad" | "flat"; arrow: "▲" | "▼" | "" }`; `trend(cur: number, prev: number | null, opts: { higherIsBetter: boolean; unit: "pct" | "point"; whole: number }): Trend` → `naik 12%`, `turun 1,2 poin`, `tetap`, atau `Data belum cukup`
  - `type Period = 7 | 30 | 90 | 365`; `type Bucket = "day" | "week" | "month"`; `type AnalyticsParams = { period: Period; compare: boolean; serviceId: string | null; from: string; to: string; bucket: Bucket }` (ISO string); `parseAnalyticsParams(sp: Record<string, string | string[] | undefined>, now: Date): AnalyticsParams`; `analyticsHref(p: Partial<{ period; compare; serviceId }>, base: AnalyticsParams): string`
  - `type CancelCategory = "PAYMENT_EXPIRED" | "CUSTOMER" | "MERCHANT" | "REQUEST_REJECTED" | "REQUEST_EXPIRED" | "OTHER"`; `CANCEL_LABEL: Record<CancelCategory, string>` = `DP tidak dibayar tepat waktu`, `Dibatalkan pelanggan`, `Dibatalkan Anda`, `Permintaan ditolak`, `Permintaan kedaluwarsa`, `Lainnya`; `cancelCategory(reason: string | null): CancelCategory` (cermin SQL Task 2, tabel kasus sama)

- [ ] **Step 1: Tes gagal** `format.test.ts`: `rpShort(18450000) === "Rp18,4 jt"`, `rpShort(340000) === "Rp340 rb"`, `rpShort(900) === "Rp900"`; `rate(1, 0) === null`; `sampleGate(9) === false`, `sampleGate(10) === true`; `pctText(0.063, 142) === "6,3%"`, `pctText(0.5, 4) === "Data belum cukup"`; `trend(112, 100, { higherIsBetter: true, unit: "pct", whole: 50 })` → `{ text: "naik 12%", tone: "good", arrow: "▲" }`; `trend(0.111, 0.091, { higherIsBetter: false, unit: "point", whole: 171 })` → `{ text: "naik 2 poin", tone: "bad" }`; `trend(5, null, ...)` → tone `flat`; `whole: 3` → `Data belum cukup`.
- [ ] **Step 2: Tes gagal** `params.test.ts` (now = `2026-12-01T05:00:00Z`): tanpa param → period 30, compare true, serviceId null, bucket `day`, `to = "2026-12-01T17:00:00.000Z"` (awal 2 Des WIB), `from = "2026-11-01T17:00:00.000Z"`; `periode=90` → bucket `week`; `periode=365` → `month`; `periode=abc` → 30; `banding=0` → compare false; `layanan=` bukan uuid → null; `analyticsHref({ serviceId: null }, base)` menghapus `layanan` dan mempertahankan `periode`.
- [ ] **Step 3: Tes gagal** `cancel.test.ts`: `PAYMENT_EXPIRED` dan `DP tidak dibayar dalam batas waktu` → `PAYMENT_EXPIRED`; `CUSTOMER`, `Dibatalkan pelanggan` → `CUSTOMER`; `MERCHANT`, `Dibatalkan oleh merchant` → `MERCHANT`; `Permintaan ditolak merchant` → `REQUEST_REJECTED`; alasan kedaluwarsa permintaan (ambil teks persis dari migration yang menulis `cancel_reason = case when status = 'REQUESTED'`) → `REQUEST_EXPIRED`; `null`, `"xyz"` → `OTHER`.
- [ ] **Step 4:** `npx tsx --conditions=react-server --test src/lib/analytics/{format,params,cancel}.test.ts` → FAIL. Implementasi. → PASS.
- [ ] **Step 5:** Token warna dan `DESIGN.md`; pasang Recharts versi pasti (`npm i recharts@<versi>`), cek peer React 19 tanpa `--force`. `npm run check` hijau. Commit `Tambah palet Sunkist dan aturan analitik murni`.

### Task 2: RPC ringkasan dan uang

**Files:**
- Create: `supabase/migrations/20261202000100_analytics_overview_revenue.sql`
- Modify: `supabase/tests/99_verify.sql` (bagian 93), `src/types/database.ts` (`Functions`), `docs/ERROR-CODES.md` (BK105)

**Interfaces:**
- Produces (SQL, semua `security definer`, `stable`, `set search_path = ''`):
  - `public.analytics_window(p_from timestamptz, p_to timestamptz) returns void` (internal, tanpa grant): raise `BK105` bila salah satu null, `p_to <= p_from`, atau `p_to - p_from > interval '400 days'`
  - `public.analytics_cancel_category(p_reason text) returns text` (`immutable`, internal): pemetaan sama dengan `cancelCategory`
  - `public.analytics_overview(p_from timestamptz default null, p_to timestamptz default null, p_service_id uuid default null) returns jsonb`:
    `{"current": T, "previous": T, "spark": {"revenue": [12 angka], "confirmed": [12], "no_show": [12], "cancelled": [12]}}`, `T = {"revenue", "revenue_bookings", "paid_bookings", "owed", "owed_count", "created", "confirmed", "marked", "no_show", "cancelled", "returning"}`; `previous.owed` dan `previous.owed_count` null (ukuran saat ini). `spark` = 12 irisan sama panjang dari periode.
  - `public.analytics_revenue(p_from default null, p_to default null, p_bucket text default null, p_service_id uuid default null) returns jsonb`:
    `{"buckets": [{"start": "YYYY-MM-DD", "online": n, "deposit": n, "on_site": n, "orders": n, "previous": n}], "methods": {"gateway", "cash", "qris_cashier", "transfer", "other"}, "owed", "owed_count", "dp_held"}`; `p_bucket` null → `day`; nilai lain selain `day|week|month` → BK105. Ember tanpa data tetap ada (deret lengkap via `generate_series`). `previous` = total ember yang sama satu periode sebelumnya. Saat `p_service_id` diisi, `orders` dan bagian pesanan meja di `methods` = 0.
  - Grant keduanya ke `authenticated`; indeks `(merchant_id, paid_at)`, `(merchant_id, paid_on_site_at)`, `(merchant_id, created_at)` di `bookings` dan `(merchant_id, paid_at)` di `orders` bila belum ada (cek migration lama).

- [ ] **Step 1: Kasus gagal** bagian 93 (merchant A berisi, B pembanding, C kosong; satu fungsi pembantu lokal yang memanggil RPC sebagai `authenticated` dengan `request.jwt.claims` sub tertentu, pola bagian 92): `anon` tidak bisa execute keduanya; B tidak melihat angka A; C → semua nol dan larik ember lengkap; `p_service_id` milik B dipanggil A → nol; booking FULL 100.000 lunas + DEPOSIT 50.000 lunas sisa 30.000 dibayar di tempat tunai + ON_SITE 80.000 belum dibayar jadwal lewat + DEPOSIT 40.000 lunas jadwal besok sisa 60.000 + pesanan meja 25.000 lunas → `revenue = 205000`, `online = 100000`, `deposit = 50000`, `on_site = 30000`, `orders = 25000`, `owed = 80000`, `owed_count = 1`, `dp_held = 60000`; booking dibayar lalu `CANCELLED` → masuk `revenue` dan `cancelled`, tidak masuk `confirmed`; booking `paid_at = '2026-11-30 16:30Z'` (23.30 WIB 30 Nov) masuk ember `2026-11-30`; `marked`/`no_show` benar; `returning` menghitung booking kedua nomor WhatsApp yang sama; `p_to <= p_from` → `BK105`; ember `week` mulai Senin.
- [ ] **Step 2:** `npm run docker:test` (log di latar, tunggu "Selesai. Baris diawali FAIL", hitung `grep -cE '\|[[:space:]]+FAIL'`, lalu `npm run docker:down`) → FAIL di 93.
- [ ] **Step 3:** Tulis migration; perbarui `database.ts`; catat BK105.
- [ ] **Step 4:** `docker:test` → FAIL 0. `npm run test:unit` hijau. Commit `Hitung ringkasan dan uang analitik di database`.

### Task 3: RPC kehilangan, waktu, sumber daya, kanal, pesanan, pengingat

**Files:**
- Create: `supabase/migrations/20261202000200_analytics_sections.sql`
- Modify: `supabase/tests/99_verify.sql` (bagian 94), `src/types/database.ts`

**Interfaces:**
- Consumes: `analytics_window`, `analytics_cancel_category` (Task 2).
- Produces (parameter `p_from default null, p_to default null` plus `p_service_id uuid default null` bila ditandai L di spek; semua grant `authenticated`):
  - `analytics_loss(p_from, p_to, p_service_id)` → `{"cancels": [{"category", "n"}], "no_show_by_dow": [{"dow": 1..7, "marked", "no_show"}]}` (7 baris selalu)
  - `analytics_timing(p_from, p_to, p_service_id)` → `{"heat": [{"dow", "hour", "n"}], "hours": {"start", "end"}, "lead": [{"bucket": "SAME_DAY"|"D1_2"|"D3_7"|"GT_7", "n"}], "customers": [{"start", "new", "returning"}]}`; `hours` dari jam buka merchant dilebarkan ke jam booking terluar, bawaan 8 sampai 21; `customers` per minggu untuk periode ≤ 90 hari, per bulan untuk 365
  - `analytics_resources(p_from, p_to, p_service_id)` → `{"services": [{"service_id", "name", "revenue", "confirmed"}], "staff": [{"id", "name", "booked_min", "available_min"}] | null, "courts": [...] | null, "tables": [{"id", "label", "booked_min", "available_min"}] | null}`; `services` 5 teratas plus satu baris `service_id = null`, `name = 'Lainnya'` bila ada sisa; `null` bila merchant tidak memakai sumber daya itu; `available_min` dari `staff_availability`, jatuh ke jam buka merchant bila staf tanpa jadwal (spek keputusan 9)
  - `analytics_channels(p_from, p_to)` → `{"revenue_by_channel": [{"channel", "revenue"}], "links": [{"link_id", "label", "clicks"}], "vouchers": [{"voucher_id", "code", "used", "discount", "revenue", "new_customers"}]}`; aturan kanal sama dengan `funnel_summary` (`20261125000300_funnel_events_attribution.sql:534`)
  - `analytics_orders(p_from, p_to)` → `{"revenue", "count", "tax", "top_items": [{"name", "qty"}]}` atau `null` bila merchant tanpa meja berpesan dan tanpa pesanan
  - `analytics_notifications(p_from, p_to)` → `[{"channel": "EMAIL"|"WHATSAPP"|"PUSH", "sent", "failed"}]`

- [ ] **Step 1: Kasus gagal** bagian 94: setiap fungsi menolak `anon`; B tidak melihat A; C kosong → larik kosong atau `null` sesuai kontrak, `no_show_by_dow` 7 baris nol; enam kategori batal dari alasan nyata; booking 23.00 WIB Sabtu masuk `dow = 6`, `hour = 23`, dan `hours.end >= 24`; `lead` mengelompokkan 0, 2, 5, 9 hari dengan benar; staf dengan jadwal 09.00 sampai 17.00 lima hari dan 2 jam booking → `available_min` dan `booked_min` cocok; staf tanpa jadwal memakai jam buka; `LINK_CLICK` dihitung per tautan; voucher `new_customers` hanya nomor yang belum pernah booking terkonfirmasi sebelumnya; pesanan `CANCELLED` tidak dihitung; `SKIPPED` dan `PENDING` tidak dihitung di pengingat.
- [ ] **Step 2:** `docker:test` → FAIL di 94. **Step 3:** migration + tipe. **Step 4:** FAIL 0, `test:unit` hijau. Commit `Hitung kehilangan, waktu, sumber daya, kanal, dan pesanan di database`.

### Task 4: Loader per bagian

**Files:**
- Create: `src/lib/analytics/load.ts` (+ `load.test.ts`), `src/lib/analytics/types.ts`

**Interfaces:**
- Consumes: RPC Task 2/3, `AnalyticsParams` (Task 1).
- Produces:
  - Tipe TS persis kontrak JSON Task 2/3: `Overview`, `Revenue`, `Loss`, `Timing`, `Resources`, `Channels`, `Orders`, `Notifications` (angka sebagai `number`)
  - `type Section<T> = { ok: true; data: T } | { ok: false; code: "ANALYTICS_RANGE_INVALID" | "ANALYTICS_LOAD_FAILED"; message: string }`
  - `loadOverview(sb, p)`, `loadRevenue(sb, p)`, `loadLoss`, `loadTiming`, `loadResources`, `loadChannels`, `loadOrders`, `loadNotifications`, `loadFunnel(sb, p)` (membungkus `funnel_summary` dan `summarizeFunnel` yang ada): semua `Promise<Section<...>>`, tidak pernah melempar; `console.error` untuk error tak terduga; teks Postgres tidak pernah masuk `message`
  - Pesan: `ANALYTICS_RANGE_INVALID` → `Rentang analitik tidak valid.`; `ANALYTICS_LOAD_FAILED` → `Bagian ini gagal dimuat.`

- [ ] **Step 1: Tes gagal** `load.test.ts` dengan `src/lib/testing/fake-supabase.ts`: RPC sukses → `{ ok: true }` dengan parameter yang dikirim persis (`p_from`, `p_to`, `p_service_id`, `p_bucket`); error `code: "BK105"` → `ANALYTICS_RANGE_INVALID`; error lain → `ANALYTICS_LOAD_FAILED` dan `message` tidak memuat teks error; `serviceId` tidak dikirim ke `loadChannels`/`loadOrders`/`loadNotifications`/`loadFunnel`.
- [ ] **Step 2:** FAIL → implementasi → PASS. Commit `Tambah loader analitik per bagian`.

### Task 5: Komponen grafik

**Files:**
- Create di `src/components/analytics/`: `kpi-card.tsx`, `revenue-chart.tsx`, `payment-donut.tsx`, `funnel-bars.tsx`, `cancel-bars.tsx`, `no-show-bars.tsx`, `heatmap.tsx`, `top-services.tsx`, `utilization.tsx`, `customers-chart.tsx`, `lead-time.tsx`, `channel-table.tsx`, `link-clicks.tsx`, `voucher-table.tsx`, `orders-card.tsx`, `notif-card.tsx`, `data-table.tsx` ("Lihat sebagai tabel"), `section-card.tsx` (judul, sub, catatan "Tidak disaring per layanan", slot kosong), `section-error.tsx`, `card-skeleton.tsx`, plus `*.stories.tsx` per grafik
- Create: `src/lib/analytics/view.ts` (+ `view.test.ts`): transformasi data RPC ke baris tampilan

**Interfaces:**
- Consumes: tipe Task 4, aturan Task 1.
- Produces (props hanya data serializable; tidak ada fungsi dari server ke client):
  - `KpiCard({ label, value, note, trend: Trend, spark: number[], color: 1..6 })`
  - `RevenueChart({ buckets: Revenue["buckets"], bucket: Bucket, compare: boolean })` (client): Recharts kolom bertumpuk `online`/`deposit`/`on_site`/`orders` (warna 1, 2, 4, 6; seri `orders` hanya bila ada nilai > 0), garis putus-putus `previous` bila `compare`, legend tombol `aria-pressed` menyembunyikan seri, klik batang menampilkan teks detail di bawah grafik, animasi mati saat `prefers-reduced-motion`
  - `Heatmap({ heat, hours, period })` (client): grid tombol per sel, `aria-label` `Sabtu jam 9.00: 14 booking`, 5 tingkat warna dari Global Constraints
  - `TopServices({ services, selectedId, hrefFor: Record<string, string> })`: tautan (`<a>`, bukan fungsi) ke `analyticsHref` yang sudah dihitung server
  - Grafik lain mengikuti papan `Main`/`Hp`; setiap grafik punya `role="img"` + `aria-label` ringkasan dan `DataTable` tersembunyi dalam `<details>`
  - `view.ts`: `kpiRows(o: Overview): KpiRow[]` (enam kartu, urutan dan label papan, `Trend` via Task 1), `funnelRows(f)` (drop dijepit 0, langkah terburuk), `cancelRows(l)`, `noShowRows(l)`, `heatLevel(n, max): 0..4`, `leadRows(t)`, `utilRows(r)`, `insight*` kalimat saran berbasis data (funnel, batal, tidak datang, terisi) mengikuti teks papan

- [ ] **Step 1: Tes gagal** `view.test.ts`: `kpiRows` untuk penyebut < 10 menampilkan `Data belum cukup`; `funnelRows` dengan langkah naik → drop 0; langkah terburuk dipilih benar; `heatLevel(0, 0) === 0`; `utilRows` dengan `available_min = 0` → baris dengan teks kosong, bukan `NaN`; kalimat saran funnel memakai nama langkah terburuk.
- [ ] **Step 2:** FAIL → implementasi `view.ts` → PASS.
- [ ] **Step 3:** Komponen dan story (data penuh, data sedikit, kosong, gelap). `npm run build-storybook` lulus; lihat story di browser bila alat tersedia, termasuk 390px. Commit `Tambah komponen grafik analitik Sunkist`.

### Task 6: Halaman Analitik

**Files:**
- Modify: `src/app/dashboard/analitik/page.tsx` (tulis ulang), `src/lib/guide/content.ts` (bagian `analytics`, target `data-tour` baru), `src/app/dashboard/_today/side-cards.tsx` hanya bila tautannya berubah
- Create: `src/app/dashboard/analitik/sections.tsx` (satu async Server Component per bagian), `src/app/dashboard/analitik/controls.tsx` (periode, banding, chip saringan: tautan, bukan state), `src/app/dashboard/analitik/loading.tsx`
- Delete: `src/app/dashboard/analitik/column-chart.tsx`, `src/lib/analytics/aggregate.ts` (+ test) bila tidak dipakai lagi (grep pemakai dulu); `funnel-section.tsx`/`funnel-channel-select.tsx` diganti komponen Task 5 bila tidak dipakai lagi

**Interfaces:**
- Consumes: Task 1, 4, 5.
- Produces: halaman sesuai papan `Main` (desktop) dan `Hp` (di bawah `md`), keadaan papan `Kosong`: usaha baru = `overview.current.created === 0` di seluruh riwayat (cek satu query `count` dengan `.eq("merchant_id")`) dengan tombol `Salin tautan halaman` dan `Buat booking manual`; gagal per bagian via `SectionError` dengan tautan `Coba lagi` (URL yang sama).

- [ ] **Step 1: Tes gagal** untuk seam yang bisa diuji: `controls` membangun href periode/banding/saringan yang benar (lewat `analyticsHref`); `content.test.ts` hijau dengan target baru.
- [ ] **Step 2:** Implementasi halaman: `requireMerchant`, gate STUDIO tetap, `parseAnalyticsParams(await searchParams, new Date())`, setiap bagian dalam `<Suspense fallback={<CardSkeleton />}>`. Recharts hanya dimuat di halaman ini.
- [ ] **Step 3:** `npm run test:unit` dan `npm run check` hijau. Cek di browser lokal bila stack Supabase lokal tersedia (merchant dengan data dan tanpa data, 1280 dan 390 px); bila tidak, catat di laporan. Commit `Tulis ulang halaman Analitik dengan grafik Sunkist`.

### Task 7: Unduh CSV

**Files:**
- Create: `src/app/dashboard/analitik/csv/route.ts` (+ `route.test.ts`), `src/lib/analytics/csv.ts` (+ `csv.test.ts`)

**Interfaces:**
- Consumes: loader Task 4, `parseAnalyticsParams`.
- Produces: `GET /dashboard/analitik/csv?periode=&layanan=`; seam `handleAnalyticsCsv(deps: { getUser; getTier; loaders; now }): Promise<Response>`; `toCsv(sections): string` (UTF-8 BOM, pemisah koma, kutip ganda di-escape, angka mentah tanpa format rupiah, satu blok per bagian dengan baris judul); nama berkas `analitik-<from>-<to>.csv`.

- [ ] **Step 1: Tes gagal** `csv.test.ts`: koma dan kutip dalam nama layanan di-escape; BOM di awal. `route.test.ts`: tanpa user → 401 dengan kode tak-terautentikasi yang ada; tier bukan STUDIO → 403; BK105 → 400 `ANALYTICS_RANGE_INVALID`; sukses → 200 `text/csv; charset=utf-8` dan `Content-Disposition` attachment.
- [ ] **Step 2:** FAIL → implementasi (verifikasi sesi sendiri dengan `getUser()`, bukan bergantung proxy) → PASS. Tombol `Unduh CSV` di header menautkan ke route ini dengan param yang sama. Commit `Tambah unduh CSV analitik`.

### Task 8: Dokumentasi

**Files:**
- Modify: `AGENTS.md` (Status: satu paragraf), `docs/DECISIONS.md` (#46: agregasi SQL per bagian, palet Sunkist hanya grafik, definisi uang masuk dan belum tertagih, kanal dihitung ulang, gating tetap Studio), `docs/ERROR-CODES.md` (BK105, `ANALYTICS_*`), `docs/FSD.md` (UC Analitik dan rute CSV)

- [ ] **Step 1:** Ubah dokumen. **Step 2:** `npm run test:unit`, `npm run check`, `npm run docker:test` FAIL 0. Commit `Dokumentasikan analitik Sunkist`.
