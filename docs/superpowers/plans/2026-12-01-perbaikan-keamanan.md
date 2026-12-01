# Perbaikan keamanan (pembayaran dan OWASP): rencana kerja

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menutup temuan H1, M1 sampai M4, L1, L3, L4 (sebagian), L5 (CSP), L6, dan I5 dari tinjauan keamanan 2026-12-01, lalu menjalankan pemindaian OWASP ZAP.

**Architecture:** Perbaikan kecil per jalur: upgrade dependensi, verifikasi ulang status pembayaran ke API gateway sebelum menandai lunas, penolakan kunci sandbox di produksi, pembersih redirect berbasis `URL`, grant kolom untuk `merchants`. Setiap perbaikan punya tes positif dan negatif.

**Tech Stack:** Next.js 16.4.6, Supabase Postgres, node:test lewat `tsx`, Midtrans Core API, Xendit API, OWASP ZAP (Docker).

**Spec:** `docs/superpowers/security/2026-12-01-code-review.md` (temuan, lokasi, skenario, perbaikan terkecil). Pemilik menyetujui "perbaiki semua termasuk upgrade Next" pada 2026-12-01; CSP `script-src` (L5) ditambahkan atas permintaan pemilik 2026-12-01 (Task 6).

## Global Constraints

- `AGENTS.md` mengikat: migration baru saja; fungsi dan grant eksplisit; `src/types/database.ts`; tes `99_verify.sql` bagian berikutnya (terakhir 95); setiap error berkode stabil, pesan Indonesia, dicatat di `docs/ERROR-CODES.md` (kode BK terakhir BK105), tes positif dan negatif; Route Handler diuji lewat seam `handleX(deps)`; UI dan komentar Indonesia.
- Uang tetap langsung ke akun merchant; Marky tidak menahan dana.
- Webhook: kegagalan verifikasi yang pasti (tanda tangan salah, jumlah atau status tidak cocok) → tidak mengubah apa pun, dicatat, balas 200 agar gateway tidak mengulang tanpa akhir; kegagalan sementara (API gateway tidak terjangkau) → balas 5xx agar gateway mengulang. Tidak pernah menandai PAID tanpa verifikasi ulang yang berhasil.
- Kredensial gateway tidak pernah dikirim ke klien atau log.
- Versi dependensi persis dan terbit lebih dari dua minggu lalu.
- Migration diterapkan ke produksi sebelum deploy (butuh persetujuan pemilik).

## Review Focus

- Notifikasi asli Midtrans berstatus `pending` diputar ulang dengan `transaction_status=settlement`: booking tetap PENDING. Tes di Task 2.
- Notifikasi dengan `gross_amount` lebih kecil dari `amount_due_now`: booking tetap PENDING. Tes di Task 2.
- Token Xendit benar tetapi API Xendit mengatakan belum dibayar: booking tetap PENDING. Tes di Task 2.
- `?next=/%09/evil.com`, `/\t/evil.com`, `/ /evil.com`, `/%2F%2Fevil.com`, `https://evil.com`: semua jatuh ke halaman bawaan. Tes di Task 4.
- Merchant dengan koneksi sandbox lama di produksi: pembayaran ditolak dengan pesan jelas, bukan QR sandbox. Tes di Task 3.

---

### Task 1: Upgrade Next.js dan rapikan dependensi produksi

**Files:**
- Modify: `package.json`, `package-lock.json` (`next` dan `eslint-config-next` 16.4.6 persis; `shadcn` pindah ke `devDependencies`), file mana pun yang rusak karena upgrade

**Interfaces:**
- Produces: aplikasi berjalan di Next 16.4.6; `unstable_catchError`/`unstable_retry` di `src/app/dashboard/analitik/*` tetap bekerja atau diganti API stabil yang setara bila 16.4 menggantinya.

- [ ] **Step 1:** Baca panduan upgrade 16.3 dan 16.4 di `node_modules/next/dist/docs/` setelah instal (cari "upgrading"); catat perubahan yang menyentuh repo (proxy, `searchParams`, error file, `next/og`, server actions).
- [ ] **Step 2:** `npm i next@16.4.6 eslint-config-next@16.4.6 --save-exact`; pindahkan `shadcn` ke `devDependencies` (cek `npm run build` tetap menemukan `shadcn/tailwind.css`).
- [ ] **Step 3:** `npm run check`, `npm run build-storybook`; perbaiki yang rusak sesuai panduan, tanpa codemod menyeluruh.
- [ ] **Step 4:** `npm audit --omit=dev`: catat sisa advisory high/critical dan apakah terjangkau. Commit `Upgrade Next.js ke 16.4.6 dan pisahkan shadcn dari dependensi produksi`.

### Task 2: Verifikasi ulang pembayaran ke gateway sebelum lunas (M1, M2)

**Files:**
- Create: `src/lib/payments/verify-payment.ts` (+ test)
- Modify: `src/lib/payments/webhook-status.ts`, `src/lib/payments/midtrans.ts`, `src/lib/payments/xendit.ts`, `src/app/api/webhooks/[provider]/route.ts` (+ test), `docs/ERROR-CODES.md`

**Interfaces:**
- Produces:
  - `type VerifiedPayment = { status: "PAID" | "PENDING" | "FAILED"; amount: number; reference: string }`
  - `verifyMidtransPayment(orderId: string, serverKey: string, fetchImpl?: typeof fetch): Promise<VerifiedPayment>`: `GET /v2/{order_id}/status` di host produksi atau sandbox sesuai kunci; PAID hanya bila `status_code === "200"` dan `transaction_status` `settlement` atau `capture` dengan `fraud_status` `accept`
  - `verifyXenditPayment(ref: { kind: "qr" | "invoice"; id: string }, secretKey: string, fetchImpl?): Promise<VerifiedPayment>`: baca status lewat API Xendit (QR: pembayaran untuk `qr_id`; invoice: `GET /v2/invoices/{id}`)
  - Webhook booking: setelah tanda tangan/token valid, panggil verifikasi ulang; tandai PAID hanya bila `status === "PAID"` dan `amount === amount_due_now` (Midtrans `gross_amount` berbentuk `"100000.00"`: bandingkan sebagai bilangan bulat rupiah); jalur pesanan meja memakai verifikasi yang sama sebelum `settle_order_payment`
  - Kode baru: `BK106` (status atau jumlah tidak cocok dengan gateway; dicatat, balas 200, tidak sampai ke pengguna), `BK107` (gateway tidak bisa diverifikasi; balas 503 agar diulang)

- [ ] **Step 1: Tes gagal** `verify-payment.test.ts` dengan `fetchImpl` palsu: Midtrans `settlement`+`200` → PAID; `pending` → PENDING; `capture`+`fraud_status: "challenge"` → bukan PAID; `gross_amount: "100000.00"` → `amount: 100000`; HTTP 500 atau jaringan gagal → melempar galat yang dipetakan BK107; Xendit QR dibayar → PAID dengan jumlah; belum dibayar → PENDING.
- [ ] **Step 2: Tes gagal** di seam webhook: notifikasi `pending` asli diputar ulang sebagai `settlement` sementara API bilang pending → booking tetap PENDING, balasan 200, log BK106; jumlah API < `amount_due_now` → tetap PENDING; API gagal → 503 dan tidak ada UPDATE; jalur sukses → PAID sekali (idempoten); token Xendit benar tetapi API bilang belum bayar → PENDING; jalur pesanan meja tetap lunas hanya lewat `settle_order_payment` setelah verifikasi.
- [ ] **Step 3:** Implementasi; kunci rahasia diambil dengan cara yang sudah ada (`get_payment_credential`, didekripsi di server), tidak pernah dicatat.
- [ ] **Step 4:** `npm run test:unit`, `npm run check`. Commit `Verifikasi ulang pembayaran ke gateway sebelum menandai lunas`.

### Task 3: Tolak kunci sandbox di produksi (M3)

**Files:**
- Modify: `src/lib/validations/payment-connection.ts`, `src/app/dashboard/payments/actions.ts`, jalur charge (`src/lib/payments/charge-booking.ts`, checkout pesanan meja), `src/app/dashboard/payments/*` (tampilan), `docs/ERROR-CODES.md`
- Create: `src/lib/payments/environment.ts` (+ test)

**Interfaces:**
- Produces: `isSandboxCredential(provider, key): boolean` (Midtrans `SB-Mid-server-`/`SB-Mid-client-`, Xendit `xnd_development_`); `paymentsLiveOnly(): boolean` = produksi Vercel (`VERCEL_ENV === "production"`) kecuali env `ALLOW_SANDBOX_PAYMENTS=true`; kode `BK108` "Kunci uji (sandbox) tidak bisa dipakai di halaman yang sudah tayang. Pakai kunci produksi dari dashboard gateway."

- [ ] **Step 1: Tes gagal**: `isSandboxCredential` untuk tiap prefiks dan kunci produksi; menyimpan kunci sandbox saat `paymentsLiveOnly()` → BK108; membuat charge dengan koneksi sandbox lama saat live → BK108, tidak ada panggilan gateway; di luar produksi tetap boleh.
- [ ] **Step 2:** Implementasi; halaman Pembayaran menampilkan label "Mode uji" bila koneksi sandbox (di luar produksi) dan peringatan bila koneksi sandbox lama ada di produksi.
- [ ] **Step 3:** Cek produksi lewat MCP (baca saja) berapa koneksi yang memakai kunci sandbox (hitung, tanpa menampilkan kunci; kolom mode atau prefiks terenkripsi tidak terbaca → catat di laporan bahwa hanya bisa dicek lewat kolom mode bila ada). Commit `Tolak kunci sandbox di produksi`.

### Task 4: Redirect setelah masuk hanya ke path internal (M4)

**Files:**
- Modify: `src/lib/routes.ts` (`sanitizeRedirect`) (+ test baru atau yang ada)

**Interfaces:**
- Produces: `sanitizeRedirect(value, fallback)` menolak nilai yang setelah `decodeURIComponent` sekali mengandung karakter kontrol atau spasi, `\`, awalan `//`; lalu `new URL(value, "https://marky.invalid")` harus ber-origin `https://marky.invalid`; mengembalikan `pathname + search + hash` hasil parse.

- [ ] **Step 1: Tes gagal**: `/dashboard` → `/dashboard`; `/dashboard/bookings?b=1#x` utuh; `/\t/evil.com`, `/%09/evil.com`, `/\n/evil.com`, `/ /evil.com`, `//evil.com`, `/\\evil.com`, `/%2F%2Fevil.com`, `https://evil.com`, `javascript:alert(1)`, `%2F%2Fevil.com` → fallback.
- [ ] **Step 2:** Implementasi → PASS; cek semua pemanggil (`src/app/(auth)/actions.ts`, callback OAuth/magic link) tetap lulus tesnya. Commit `Perketat pembersih redirect setelah masuk`.

### Task 5: Grant kolom `merchants`, kedaluwarsa QR, batas laju, garam IP (L1, L3, L4, I5)

**Files:**
- Create: `supabase/migrations/20261203000100_merchants_insert_columns.sql`; Modify: `supabase/tests/99_verify.sql` (bagian 96)
- Modify: `src/lib/payments/xendit.ts`, `src/lib/payments/midtrans.ts` (kedaluwarsa QR = `expires_at` booking), `src/lib/booking/rate-limit.ts`, `src/app/api/vouchers/check/route.ts`, `src/app/api/username-check/route.ts`, `src/lib/env/server.ts`

**Interfaces:**
- Produces: `authenticated` hanya boleh `insert` kolom yang memang ditulis app saat mendaftar (baca `handle_new_user` dan semua `.from("merchants").insert/upsert` untuk daftarnya), tidak termasuk `subscription_tier` dan `active_payment_provider`; QR Midtrans (`custom_expiry`) dan Xendit (`expires_at`) berakhir paling lambat saat `expires_at` booking; cek voucher dan cek username gagal tertutup (429 kode yang ada) bila tabel batas laju error; `IP_HASH_SALT` opsional, jatuh ke kunci lama bila kosong.

- [ ] **Step 1: Kasus gagal** bagian 96: `authenticated` tidak punya hak insert pada `subscription_tier` dan `active_payment_provider`; insert kolom yang diizinkan tetap jalan untuk baris milik sendiri; pendaftaran baru (trigger) tetap membuat merchant. `docker:test` → FAIL → migration → FAIL 0.
- [ ] **Step 2: Tes gagal** unit: payload charge Midtrans dan Xendit memuat kedaluwarsa yang sama dengan `expires_at` booking (format sesuai dokumen masing-masing gateway; cek dokumen resmi); voucher/username check saat RPC batas laju error → 429; hash IP memakai `IP_HASH_SALT` bila ada.
- [ ] **Step 3:** Implementasi → PASS. Commit `Batasi kolom insert merchants, samakan kedaluwarsa QR, dan perketat batas laju`.

### Task 6: CSP ber-nonce dengan `script-src` (L5, ZAP 10055)

Pemilik meminta 2026-12-01 agar ini masuk cabang ini.

**Files:**
- Modify: `src/lib/security-headers.ts` (+ test), `src/proxy.ts` (nonce per request, pola resmi di `node_modules/next/dist/docs/` panduan Content Security Policy untuk versi Next terpasang), `next.config.*` bila header CSP pindah dari sana, komponen yang menyisipkan `<script>`: `src/components/booking-page/pixel-scripts.tsx` (atau nama sebenarnya), JSON-LD di landing dan FAQ, Sentry, skrip tema/`next-themes` bila ada
- Test: `src/lib/security-headers.test.ts`

**Interfaces:**
- Produces: `buildCsp(nonce: string, opts: { dev: boolean }): string` dengan minimal `default-src 'self'`, `script-src 'self' 'nonce-<n>' 'strict-dynamic'` (plus `'unsafe-eval'` hanya saat dev), `style-src 'self' 'unsafe-inline'` (gaya inline React/Tailwind dan variabel tema; dicatat sebagai keputusan), `img-src 'self' data: blob: https:`, `font-src 'self' data:`, `connect-src` untuk Supabase (`NEXT_PUBLIC_SUPABASE_URL` http dan wss), Sentry (bila DSN ada), dan endpoint pixel (Meta, TikTok, GA4) yang benar-benar dipakai, `media-src 'self' blob: https:` (klip staf, galeri), `frame-src` hanya yang diperlukan (misalnya halaman bayar gateway bila disematkan; bila tidak, `'none'`), plus direktif yang sudah ada (`frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `object-src 'none'`) dan `upgrade-insecure-requests`. Nonce diteruskan ke Server Components lewat header request (`x-nonce`) sesuai dokumen Next, dan setiap `<script>` inline/eksternal milik app memakai nonce itu.
- Halaman yang mengirim CSP lain (misalnya `/pesanan` dengan `no-referrer`) tetap memakai `buildCsp` yang sama.

- [ ] **Step 1:** Baca panduan CSP Next untuk versi terpasang (nonce lewat proxy, dampak ke rendering statis, `strict-dynamic`). Inventaris semua `<script>`/`next/script`/`dangerouslySetInnerHTML` dan semua host eksternal yang dimuat (grep `https://` di `src/`, env `NEXT_PUBLIC_*`), tulis daftarnya di laporan.
- [ ] **Step 2: Tes gagal** `security-headers.test.ts`: `buildCsp` memuat `script-src` dengan nonce dan `'strict-dynamic'`, tidak memuat `'unsafe-inline'` di `script-src`, `'unsafe-eval'` hanya bila `dev`, `default-src 'self'`, `connect-src` memuat host Supabase dari env, direktif lama tetap ada; nonce berbeda tiap panggilan proxy (uji seam proxy bila ada).
- [ ] **Step 3:** Implementasi. Halaman yang jadi dinamis karena nonce dicatat di laporan (landing, `/untuk/*`, `/[username]`): ukur perubahan output `next build` (rute statis menjadi dinamis) dan sebutkan dampaknya; bila panduan Next menawarkan alternatif tanpa memaksa dinamis untuk halaman tanpa skrip inline, pakai dan jelaskan.
- [ ] **Step 4:** Verifikasi di browser (`npm run build && npm start` dengan env lokal, Playwright bila ada): landing, `/masuk`, `/[username]` contoh dengan pixel uji, dashboard; konsol tanpa pelanggaran CSP (`Refused to execute`/`Refused to load`). Bila Supabase lokal tidak tersedia, minimal landing dan `/masuk` dan catat sisanya. `npm run test:unit`, `npm run check`, `npm run build-storybook`. Commit `Tambah CSP ber-nonce dengan script-src`.

### Task 7: Dokumentasi

- [ ] `docs/DECISIONS.md` #47 (verifikasi ulang gateway, BK106 sampai BK108, sandbox di produksi, redirect), `docs/ERROR-CODES.md`, `AGENTS.md` Status satu paragraf dan aturan baru "webhook tidak pernah menandai lunas tanpa verifikasi ulang ke gateway", `docs/SETUP.md` (`ALLOW_SANDBOX_PAYMENTS`, `IP_HASH_SALT`). `npm run test:unit`, `npm run check`, `npm run docker:test` FAIL 0. Commit `Dokumentasikan perbaikan keamanan`.

### Task 8: Pemindaian OWASP ZAP

- [ ] Produksi: `zap-baseline.py` pasif saja (tanpa serangan) ke `https://booka-azure.vercel.app`.
- [ ] Lokal: stack Supabase lokal terisolasi (project id `markysec`, port 553xx) dengan semua migration, data uji, `npm run build && npm start` dengan env lokal; `zap-full-scan.py` aktif ke app lokal, termasuk area dashboard lewat sesi login uji.
- [ ] Ringkas temuan ZAP (risiko, URL, bukti) ke `docs/superpowers/security/2026-12-0x-zap.md`; temuan nyata baru menjadi tugas perbaikan berikutnya.
