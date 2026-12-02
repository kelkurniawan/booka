# Bahasa rilis 1: fondasi, pengaturan bahasa merchant, dashboard 4 bahasa

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merchant memilih bahasa dashboard (Indonesia, English, 中文, 日本語) di Pengaturan, dan seluruh dashboard, onboarding, panduan, pesan galat, serta notifikasi untuk merchant tampil dalam bahasa itu.

**Architecture:** next-intl 4 tanpa routing: `src/i18n/request.ts` memilih bahasa per permintaan dari header yang dipasang proxy (`x-pathname`, `x-visitor-locale`) dan `merchants.locale` untuk wilayah merchant (`/dashboard`, `/onboarding`). Teks pindah ke katalog `messages/<locale>/<namespace>.json`; satu namespace per area sehingga task area bisa dikerjakan paralel. Halaman pengunjung tetap Indonesia sampai rilis 2.

**Tech Stack:** Next.js 16.4.6 App Router, next-intl 4.16, Supabase, `node:test` lewat tsx.

**Spec:** `docs/superpowers/specs/2026-12-02-bahasa-design.md` (rilis 1 = butir 1 "Urutan rilis").

## Global Constraints

- Baca `AGENTS.md`; aturannya mengikat. Komentar kode tetap Indonesia; teks UI tidak lagi ditulis langsung di komponen wilayah merchant, melainkan di katalog.
- Bahasa merchant: `id`, `en`, `zh`, `ja`. Label pemilih persis: `Bahasa Indonesia`, `English`, `中文`, `日本語`. Tag BCP 47 untuk `<html lang>` dan `Intl`: `id`, `en`, `zh-CN`, `ja`.
- Wilayah merchant = path diawali `/dashboard` atau `/onboarding`. Wilayah pengunjung di rilis 1 selalu `id` (tidak ada teks pengunjung yang berubah).
- Bahasa merchant: `merchants.locale`; bila null, `x-visitor-locale` dari proxy (cookie `NEXT_LOCALE` → negara `x-vercel-ip-country` (`ID` → `id`, lain → `en`) → `Accept-Language` → `id`; User-Agent bot → `id`).
- Katalog: `messages/<locale>/<namespace>.json`, kunci camelCase bertingkat. Namespace wilayah merchant wajib ada di keempat bahasa dengan kunci identik (tes kesetaraan). Tidak ada fallback diam-diam.
- Glosarium wajib (`messages/GLOSSARY.md`, dibuat Task 1): Rupiah tetap `Rp150.000` di semua bahasa; `WIB` tetap; `QRIS`, `Midtrans`, `Xendit` tidak diterjemahkan; DP → en `Deposit` / zh `定金` / ja `前金`; booking → `Booking` / `预约` / `予約`; pelanggan → `Customer` / `客户` / `お客様`; invoice → `Invoice` / `发票` / `請求書`; lunas → `Paid` / `已付款` / `支払い済み`; layanan → `Service` / `服务` / `サービス`; staf → `Staff` / `员工` / `スタッフ`; jadwal → `Schedule` / `日程` / `スケジュール`.
- Terjemahan en/zh/ja dibuat implementer; teks Indonesia tetap persis teks yang ada sekarang (kunci `id` = teks lama).
- Uji teks tersisa: `src/i18n/no-hardcoded-text.test.ts` (Task 1) memindai direktori yang terdaftar di `src/i18n/extracted-dirs.ts`; setiap task area menambahkan direktorinya ke daftar itu.
- Migration `20261206000100_merchant_locale.sql`; bagian `99_verify.sql` berikutnya 111. Tanpa Supabase CLI. Unit: `npx tsx --conditions=react-server --test <file>`. Jangan dua `npm run check`/build bersamaan; jangan dua `docker:test` bersamaan.

## Review Focus

1. Merchant berbahasa `zh`/`ja` membuka halaman yang belum diekstrak: tidak boleh ada teks Indonesia tersisa di wilayah merchant saat rilis. Tes: `no-hardcoded-text.test.ts` mencakup semua direktori wilayah merchant di Task 13.
2. Merchant mengganti bahasa lalu membuka perangkat lain: bahasa ikut (disimpan di akun, bukan cookie). Tes: Task 2 (`getMerchantLocale` membaca kolom, bukan cookie).
3. Halaman pengunjung (`/[username]`, `/pesanan`, `/meja`, landing) tidak berubah di rilis 1, termasuk `<html lang="id">`. Tes: Task 1 (`resolveRequestLocale` untuk path pengunjung = `id`).
4. Tanggal dan nominal di dashboard tetap WIB dan `Rp150.000` di semua bahasa; nama hari/bulan ikut bahasa. Tes: Task 1 (`format.test.ts`).
5. Notifikasi ke merchant (cron dan webhook, tanpa request) memakai `merchants.locale`; pesan ke pelanggan tetap Indonesia. Tes: Task 12.

---

### Task 1: Fondasi i18n

**Files:**
- Create: `src/i18n/locales.ts`, `src/i18n/detect.ts` (+tes), `src/i18n/request.ts`, `src/i18n/messages.ts` (+tes kesetaraan), `src/i18n/no-hardcoded-text.test.ts`, `src/i18n/extracted-dirs.ts`, `messages/{id,en,zh,ja}/common.json`, `messages/GLOSSARY.md`
- Modify: `package.json` (`next-intl@^4.16.2`), `next.config.ts` (plugin next-intl ke `./src/i18n/request.ts`), `src/proxy.ts` (header `x-pathname`, `x-visitor-locale` di kedua cabang, termasuk domain sendiri), `src/app/layout.tsx` (`lang` dari bahasa permintaan, `openGraph.locale` tetap `id_ID` di rilis 1), `src/lib/format.ts` (+tes), `src/app/globals.css` (fallback font CJK untuk `:lang(zh-CN)` dan `:lang(ja)`)

**Interfaces:**
- Produces:
  - `LOCALES = ["id","en","zh","ja"] as const`, `type Locale`, `VISITOR_LOCALES = ["id","en"] as const`, `type VisitorLocale`, `LOCALE_LABEL: Record<Locale,string>`, `LOCALE_TAG: Record<Locale,string>`, `isLocale(v: unknown): v is Locale`.
  - `detectVisitorLocale(input: { cookie?: string | null; country?: string | null; acceptLanguage?: string | null; userAgent?: string | null }): VisitorLocale` (urutan Global Constraints; bot → `id`).
  - `isMerchantPath(pathname: string): boolean` (`/dashboard`, `/onboarding` dan turunannya).
  - `resolveRequestLocale(input: { pathname: string; visitorLocale: VisitorLocale; merchantLocale: Locale | null }): Locale` → wilayah merchant: `merchantLocale ?? visitorLocale`; wilayah pengunjung: `"id"` (rilis 1).
  - `loadMessages(locale: Locale, namespaces: readonly string[]): Promise<Record<string, unknown>>` dan `MERCHANT_NAMESPACES` (daftar diperluas tiap task area).
  - `src/i18n/request.ts` memanggil `resolveRequestLocale` dengan `merchantLocale` dari `getMerchantLocale()` (Task 2) hanya untuk path merchant.
  - `format.ts`: semua fungsi nama hari/bulan menerima parameter opsional terakhir `locale: Locale = "id"`; Rupiah tidak berubah; `WEEKDAYS_ID`/`MONTHS_ID*` tetap diekspor untuk pemanggil lama.
- [ ] **Step 1:** tes gagal: `detect.test.ts` (cookie `en` menang atas negara `ID`; negara `US` → `en`; `ID` → `id`; tanpa negara, `Accept-Language: en-US` → `en`; Googlebot dari `US` → `id`; cookie asing `fr` diabaikan); `resolveRequestLocale` (`/dashboard/bookings` + `zh` → `zh`; `/dashboard` + null + `en` → `en`; `/pesanan/x` + `zh` → `id`; `/onboarding` → merchant); `format.test.ts` (tanggal yang sama dalam `ja` memakai nama hari Jepang dan jam WIB sama dengan `id`; `formatRupiah(150000)` sama untuk semua bahasa); `messages.test.ts` (setiap namespace di `MERCHANT_NAMESPACES` punya kunci identik di 4 bahasa; JSON valid); `no-hardcoded-text.test.ts` (memindai berkas `.tsx` di direktori `EXTRACTED_DIRS` untuk teks JSX dan atribut `placeholder`/`aria-label`/`title`/`alt` berhuruf; daftar awal kosong sehingga lulus).
- [ ] **Step 2:** FAIL. **Step 3:** implementasi; dashboard layout membungkus anak dengan `NextIntlClientProvider` berisi `MERCHANT_NAMESPACES` bahasa itu (onboarding juga, lewat layout baru `src/app/onboarding/layout.tsx` bila perlu). **Step 4:** PASS, `npx tsc --noEmit`, `npm run build` (pastikan CSP nonce dan halaman dinamis tidak berubah).
- [ ] **Step 5: Commit** "Pasang fondasi bahasa".

### Task 2: Kolom bahasa merchant dan pemilih di Pengaturan

**Files:**
- Create: `supabase/migrations/20261206000100_merchant_locale.sql`, `src/app/dashboard/settings/language-form.tsx`
- Modify: `supabase/tests/99_verify.sql` (bagian 111), `src/types/database.ts`, `src/lib/auth/session.ts` (pilih `locale`, ekspor `getMerchantLocale(): Promise<Locale | null>` ber-`cache()`), `src/app/dashboard/settings/page.tsx` dan `actions.ts`, `src/lib/guide/content.ts` (panduan Pengaturan menyebut pemilih bahasa), `messages/*/settings.json` (hanya kunci pemilih), onboarding save (isi `locale` bila null dengan bahasa permintaan saat onboarding selesai)
**Interfaces:**
- Produces: `merchants.locale text null check (locale in ('id','en','zh','ja'))`; backfill semua baris yang ada ke `'id'`; `grant update (locale)` dan select ke authenticated mengikuti pola grant per kolom; aksi `saveLocale(locale: string): Promise<ActionResult>` (zod `z.enum(LOCALES)`, klien sesi, filter id pengguna) lalu `revalidatePath("/", "layout")`.
- [ ] **Step 1:** bagian 111 (CHECK menolak `fr`; authenticated bisa update `locale` miliknya; baris lama ter-backfill `id`) dan tes aksi (bahasa asing ditolak; tersimpan untuk pengguna sesi). **Step 2:** FAIL. **Step 3:** implementasi; pemilih berupa `<select>`/radio dengan label `LOCALE_LABEL`, judul "Bahasa" dan teksnya lewat katalog. **Step 4:** PASS, `npm run docker:test` 0 FAIL.
- [ ] **Step 5: Commit** "Merchant memilih bahasa dashboard".

### Task 3 sampai Task 11: ekstraksi teks per area (bisa paralel setelah Task 2)

Setiap task area: pindahkan semua teks UI (teks JSX, atribut berteks, toast, pesan aksi server, label tabel, teks kosong) di berkas areanya ke namespace areanya untuk keempat bahasa; komponen server memakai `getTranslations(namespace)`, komponen klien `useTranslations(namespace)`; tanggal lewat `format.ts` dengan `locale`; tambahkan namespace ke `MERCHANT_NAMESPACES` dan direktori ke `EXTRACTED_DIRS`; tes yang menegaskan teks Indonesia disesuaikan agar memakai katalog `id`. Commit dengan pesan "Terjemahkan <area>".

| Task | Namespace | Direktori dan berkas |
| --- | --- | --- |
| 3 | `shell`, `today`, `billing`, `demo` | `src/app/dashboard/layout.tsx` dan komponen shell/sidebar/nav bawah (`src/components/layout`), `_today/`, `billing/`, `demo/`, `setup-alerts.tsx`, `profile-nudge*.tsx`, `page.tsx` dashboard |
| 4 | `bookings`, `schedule` | `bookings/` (termasuk `baru/`, `[id]/invoice` bila di wilayah merchant), `jadwal/`, `src/components/schedule`, `src/components/booking`, `src/components/invoice` (halaman invoice pelanggan tetap `id` karena wilayah pengunjung) |
| 5 | `services`, `availability`, `staff` | `services/`, `availability/`, `staf/` |
| 6 | `page`, `promo`, `links`, `ads` | `halaman/`, `promosi/`, `tautan/`, `iklan/` |
| 7 | `tableOrders`, `floorPlan`, `courts` | `pesanan-meja/`, `denah/`, `lapangan/`, `src/components/orders` (bagian dashboard saja) |
| 8 | `settings`, `payments`, `domain`, `analytics` | `settings/`, `payments/`, `domain/`, `analitik/`, `src/components/analytics` |
| 9 | `onboarding` | `src/app/onboarding`, `src/components/onboarding` |
| 10 | `guide` | `src/lib/guide/content.ts` (struktur dan target tetap; teks jadi kunci), `src/components/guide`; `content.test.ts` tetap lulus |
| 11 | `validation`, `errors` | `src/lib/validations/*` yang dipakai wilayah merchant (pesan zod menjadi kunci `validation.*`, diterjemahkan saat ditampilkan), pesan galat aksi dashboard dari kode (`errors.<KODE>` untuk setiap kode di `docs/ERROR-CODES.md` yang bisa tampil ke merchant), helper `errorText(t, code, fallbackKey)` |

- [ ] **Step 1 (tiap task):** perluas tes: namespace baru di tes kesetaraan, direktori baru di `no-hardcoded-text`; tes yang ada untuk area itu tetap lulus.
- [ ] **Step 2:** FAIL (pemindai menemukan teks). **Step 3:** ekstraksi dan terjemahan. **Step 4:** tes area, `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 5: Commit**.

### Task 12: Notifikasi untuk merchant dalam bahasanya

**Files:**
- Modify: `src/lib/notify/templates.ts` (+tes), `src/lib/notify/dispatch.ts`, `messages/*/notify.json`
**Interfaces:**
- Produces: fungsi `merchant*` di `templates.ts` menerima `locale: Locale` (terjemahan lewat `createTranslator` next-intl dengan katalog `notify`, tanpa request); `dispatch.ts` membaca `merchants.locale` (null → `id`) untuk pesan ke merchant. Fungsi `customer*` tidak berubah (Indonesia sampai rilis 2).
- [ ] **Step 1:** tes gagal: `merchantPaidWhatsapp(data, "ja")` berbahasa Jepang dengan nominal `Rp150.000` dan jam `WIB` sama; `customerPaidWhatsapp` tetap Indonesia; dispatch memakai locale merchant. **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS.
- [ ] **Step 5: Commit** "Notifikasi merchant mengikuti bahasanya".

### Task 13: Pemeriksaan terjemahan dan dokumen

**Files:** `src/i18n/extracted-dirs.ts` (harus mencakup semua direktori wilayah merchant), `messages/*` (perbaikan), `docs/DECISIONS.md` (#50), `AGENTS.md` (Status dan aturan "Bahasa UI" diganti: teks UI wilayah merchant lewat katalog, migration `20261206000100` diterapkan sebelum deploy), spek (status).
- [ ] **Step 1:** tes cakupan: setiap direktori di bawah `src/app/dashboard` dan `src/app/onboarding` ada di `EXTRACTED_DIRS`.
- [ ] **Step 2:** tinjau ulang katalog en/zh/ja terhadap glosarium (istilah uang, status bayar, tombol aksi), perbaiki yang tidak konsisten.
- [ ] **Step 3:** `npm run docker:test` 0 FAIL, `npm run check` lulus.
- [ ] **Step 4: Commit** "Periksa terjemahan dan catat keputusan bahasa".
