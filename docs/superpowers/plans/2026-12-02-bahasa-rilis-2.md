# Bahasa rilis 2: halaman pengunjung Indonesia/English menurut lokasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pengunjung dari Indonesia melihat situs dalam Bahasa Indonesia, dari luar Indonesia dalam English, dan bisa mengganti bahasa; landing punya `/en` untuk SEO; pelanggan menerima notifikasi dalam bahasa saat memesan.

**Architecture:** Fondasi rilis 1 dipakai ulang. `resolveRequestLocale` kini memberi bahasa pengunjung untuk path pengunjung (awalan `/en` → `en`). Namespace pengunjung (`id`/`en` saja) punya barrel sendiri dan provider di root layout untuk path pengunjung. Landing English berada di segmen `app/(marketing)/en/...`. Proxy mengalihkan `/` → `/en` untuk pengunjung non-ID tanpa cookie. `bookings.locale`/`orders.locale` disimpan lewat parameter RPC baru dan dipakai notifikasi pelanggan.

**Tech Stack:** Next.js 16.4.6, next-intl 4.16, Supabase, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-02-bahasa-design.md` (rilis 2 = butir 2 "Urutan rilis" + "Keputusan builder check" 1–6, 8).

## Global Constraints

- Baca `AGENTS.md` (aturan bahasa katalog, tema halaman publik hanya lewat `resolveTheme()`, CSP nonce, tanpa cache statis, admin client difilter, migration baru saja, parameter RPC baru default null, `ROUTES` + `reserved_usernames` untuk segmen baru).
- Bahasa pengunjung: `id`, `en` saja. Urutan: awalan path `/en` → cookie `NEXT_LOCALE` (`id`/`en`) → `x-vercel-ip-country` (`ID` → `id`, lain → `en`) → `Accept-Language` → `id`. User-Agent bot (mesin pencari, pratinjau WhatsApp/Telegram/Facebook/X) → `id` di path tanpa awalan.
- Path merchant (`/dashboard`, `/onboarding`) tidak berubah dari rilis 1.
- Cookie: `NEXT_LOCALE=<id|en>; Path=/; Max-Age=31536000; SameSite=Lax` (Secure di produksi), per host (domain sendiri ikut).
- Pengalihan landing: hanya `/` dan `/untuk/<slug>` → `/en` dan `/en/untuk/<slug>`, 302, `Cache-Control: private, no-store`, `Vary: Cookie, Accept-Language`, header keamanan tetap; tidak untuk bot, tidak bila cookie `id`, tidak di domain sendiri.
- Namespace pengunjung wajib `id` dan `en` dengan kunci dan argumen ICU identik; id = teks Indonesia lama byte-identik.
- Isi yang ditulis merchant (layanan, bio, FAQ, banner, voucher, menu) tidak diterjemahkan.
- Rupiah `Rp150.000` dan `WIB` tetap di kedua bahasa.
- Teks hukum `/syarat` dan `/privasi` tetap Indonesia; dalam English tampil catatan di atas: "This document is in Indonesian. The Indonesian version is the governing version." (persis).
- Pengganti bahasa: label `Bahasa Indonesia` / `English`, tampil di header landing, halaman auth, halaman booking merchant, `/pesanan`, `/meja`.
- Migration `20261207000100_visitor_locale.sql`; bagian `99_verify.sql` berikutnya 112. Tanpa Supabase CLI. Jangan dua `docker:test`/build bersamaan.

## Review Focus

1. Merchant di dashboard berbahasa zh/ja membuka pratinjau halaman di `/dashboard/halaman`: komponen halaman booking hanya punya katalog id/en → pratinjau wajib dirender dengan provider `id` agar tidak galat. Tes: Task 4.
2. Tautan merchant yang dibagikan (bio, iklan `?t=`, domain sendiri) tetap sama dan tidak dialihkan; hanya `/` dan `/untuk/*` yang dialihkan. Tes: Task 2.
3. Googlebot dari AS ke `/` mendapat Indonesia tanpa pengalihan; `/en` terindeks dengan hreflang. Tes: Task 2.
4. Booking dibuat dalam English → pengingat H-1 berbahasa English; booking manual merchant → Indonesia. Tes: Task 7, Task 8.
5. Invoice dokumen: di `/pesanan/[token]/invoice` mengikuti bahasa pengunjung; di dashboard mengikuti `bookings.locale` (null → id), tidak memakai bahasa dashboard merchant. Tes: Task 5.

---

### Task 1: Fondasi pengunjung dan migration

**Files:** `src/i18n/{locales.ts,detect.ts,request.ts,messages.ts}` (+tes), `messages/id/visitor.ts` (barrel namespace pengunjung), `src/app/layout.tsx`, `src/components/language-switcher.tsx` (+ helper cookie), `src/lib/routes.ts`, `supabase/migrations/20261207000100_visitor_locale.sql`, `supabase/tests/99_verify.sql` (112), `src/types/database.ts`.
**Interfaces (Produces):**
- `resolveRequestLocale({ pathname, visitorLocale, merchantLocale })`: path merchant tetap; path diawali `/en` (atau `/en/…`) → `"en"`; path pengunjung lain → `visitorLocale`.
- `VISITOR_NAMESPACES` dari `idVisitorMessages` (barrel `messages/id/visitor.ts`, mulai `{ visitorCommon }`); tes kesetaraan: namespace pengunjung wajib `id`+`en`; namespace merchant tetap 4 bahasa.
- Root layout: untuk path pengunjung bungkus anak dengan `NextIntlClientProvider` berisi `VISITOR_NAMESPACES` bahasa itu; `<html lang>` = `LOCALE_TAG`; `openGraph.locale` `id_ID`/`en_US`.
- `LanguageSwitcher({ current: VisitorLocale; enHref?: string; idHref?: string })`: klien; menulis cookie lalu `router.refresh()`, atau berpindah ke `enHref`/`idHref` bila diberikan (landing).
- `ROUTES.landingEn = "/en"`, `ROUTES.industryEn(slug)`.
- Migration: `insert into reserved_usernames ('en')`; `bookings.locale text null check (locale in ('id','en'))`, `orders.locale` sama; `create_booking(..., p_locale text default null)` (salin badan dari `20261204000300`, simpan `nullif` valid) dan `create_table_order(..., p_locale text default null)` (salin dari `20261130000300`); grant eksekusi sama seperti sebelumnya; drop tanda tangan lama.
- [ ] **Step 1:** tes gagal: resolve (`/en` → en, `/en/untuk/salon` → en, `/pesanan/x` + en → en, `/[username]` + id → id, `/dashboard` + zh merchant → zh); kesetaraan id/en namespace pengunjung; switcher menulis cookie dengan atribut persis; 99_verify 112 (en tercadang, CHECK locale, RPC menyimpan `en`, `fr` → null atau ditolak sesuai desain: ditolak lewat CHECK bila diteruskan; RPC meneruskan hanya `id`/`en`, selain itu null).
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS, `npm run docker:test` 0 FAIL, `npx tsc --noEmit`, build.
- [ ] **Step 5: Commit** "Pasang fondasi bahasa pengunjung".

### Task 2: Landing English, SEO, dan pengalihan menurut negara

**Files:** `src/app/(marketing)/**` (segmen `en/` baru yang memakai ulang komponen landing), `src/components/landing/*`, `src/lib/marketing/*` (teks jadi kunci namespace `landing` dan `industries`; data tetap), `src/app/sitemap.ts`, `src/app/robots.ts` bila perlu, OG/JSON-LD, `src/proxy.ts` (pengalihan), `src/app/{syarat,privasi}/page.tsx` (catatan English), tes.
**Interfaces:** komponen landing menerima bahasa dari request; `generateMetadata` memberi `alternates.languages` `{ id: "/…", en: "/en/…", "x-default": "/en/…" }`; sitemap memuat kedua versi; pengalihan memakai fungsi murni `landingRedirect({ pathname, cookie, country, userAgent, isCustomDomain }): string | null` (+tes).
- [ ] Tes: `landingRedirect` (`/` + US tanpa cookie → `/en`; `/untuk/salon` + DE → `/en/untuk/salon`; cookie id → null; Googlebot → null; `/michael-kurniawan` → null; `/en` → null; domain sendiri → null); hreflang ada di `/` dan `/en`; sitemap punya `/en`; id landing byte-identik; no-hardcoded-text untuk direktori landing.
- [ ] Implementasi, PASS, build. **Commit** "Landing English dan pengalihan menurut negara".

### Task 3: Halaman auth

**Files:** `src/app/(auth)/**`, namespace `auth` (id/en). Pesan galat auth dan zod di sana lewat katalog. Pengganti bahasa di halaman auth.
- [ ] Tes no-hardcoded-text + id byte-identik; **Commit** "Terjemahkan halaman masuk dan daftar".

### Task 4: Halaman booking merchant

**Files:** `src/app/[username]/**` (termasuk `terima-kasih`), `src/components/booking-page/*`, pita demo, namespace `booking` (id/en). Pratinjau `/dashboard/halaman` dibungkus provider `id` + katalog pengunjung (Review Focus 1). Alur booking mengirim `locale` (bahasa halaman) di body `POST /api/bookings`. Pengganti bahasa di halaman.
- [ ] Tes: pratinjau render dengan locale merchant `zh` tanpa galat; body booking memuat `locale`; id byte-identik; **Commit** "Terjemahkan halaman booking".

### Task 5: Halaman pesanan pelanggan dan invoice

**Files:** `src/app/pesanan/**`, `src/components/booking/*`, `src/components/invoice/*` (label dokumen per bahasa), namespace `order` dan `invoiceDoc` (id/en). Invoice dashboard memakai `bookings.locale ?? "id"` lewat `createTranslator` (Review Focus 5).
- [ ] Tes: invoice pelanggan en, invoice dashboard mengikuti `bookings.locale`; id byte-identik; **Commit** "Terjemahkan halaman pesanan dan invoice".

### Task 6: Halaman tamu meja

**Files:** `src/app/meja/**`, `src/components/orders/*`, namespace `table` (id/en); pesan dari meja mengirim `locale` ke `POST /api/meja/[qr]/pesan`.
- [ ] Tes id byte-identik, body memuat `locale`; **Commit** "Terjemahkan halaman tamu meja".

### Task 7: Galat API publik dan penyimpanan bahasa pesanan

**Files:** `src/app/api/{bookings,pesanan,vouchers,slots,meja,username-check}/**`, `src/lib/booking/errors.ts`, `src/lib/orders/errors.ts`, namespace `visitorErrors` (id/en).
**Interfaces:** `requestVisitorLocale(request): VisitorLocale` (body `locale` bila ada dan valid → cookie → `Accept-Language` → `id`); pesan galat JSON dipilih per bahasa itu, kode stabil tidak berubah; `POST /api/bookings` dan `POST /api/meja/[qr]/pesan` meneruskan `p_locale`.
- [ ] Tes: galat yang sama dalam id byte-identik dan en terjemahan; `p_locale` diteruskan; nilai asing → id; **Commit** "Galat API publik mengikuti bahasa pengunjung".

### Task 8: Notifikasi pelanggan dalam bahasa pesanan

**Files:** `src/lib/notify/{templates.ts,dispatch.ts}` (+tes), namespace `customerNotify` (id/en), pengingat cron.
**Interfaces:** fungsi `customer*` menerima `locale: VisitorLocale` (default `id`); dispatch membaca `bookings.locale`/`orders.locale` (null → `id`).
- [ ] Tes: golden id tidak berubah; booking `en` → WhatsApp/email/push pelanggan English; **Commit** "Notifikasi pelanggan mengikuti bahasa pesanan".

### Task 9: Pemeriksaan akhir dan dokumen

**Files:** `docs/DECISIONS.md` (#51), `AGENTS.md`, `docs/NOTIFIKASI.md`, `docs/ERROR-CODES.md`, spek (status).
- [ ] Cakupan: semua direktori halaman pengunjung di `EXTRACTED_DIRS`; `npm run docker:test` 0 FAIL; `npm run check` lulus; uji asap `next start`: `/` dari US → 302 `/en`; `/` sebagai Googlebot → 200 `lang="id"`; `/en` → `lang="en"` dengan hreflang; `/michael-kurniawan` dari US → `lang="en"`; cookie `id` → Indonesia. **Commit** "Periksa rilis bahasa 2 dan catat keputusan".
