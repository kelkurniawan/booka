# Pesan Meja QR dan Invoice: Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tamu restoran memesan lewat QR meja, membayar di kasir atau lewat gateway merchant, dan mendapat invoice bermerek merchant.

**Architecture:** Tabel dan RPC baru, terpisah dari `bookings`. Semua uang dan transisi status dihitung di Postgres. Halaman tamu dilayani server dengan token lewat service role. Satu fungsi pelunasan untuk webhook dan kasir.

**Tech Stack:** Next.js 16, Supabase (Postgres, RLS), Zod, `qrcode` (sudah terpasang).

**Spec:** `docs/superpowers/specs/2026-11-30-pesan-meja-qr-dan-invoice-design.md`

**Eksekusi:** native, di sesi ini. Tanpa commit sampai pemilik memintanya.

## Global Constraints

- Migration baru berawalan `202611300001..`; migration lama tidak diedit; tiap berkas diakhiri `notify pgrst, 'reload schema';`.
- Tabel baru: `revoke all ... from anon, authenticated`, RLS aktif, grant per kolom. Fungsi baru: grant EXECUTE eksplisit.
- `createAdminClient()` selalu difilter `merchant_id`.
- `src/types/database.ts` memakai `type`, bukan `interface`.
- Bahasa UI dan komentar Indonesia. Baca `node_modules/next/dist/docs/` sebelum memakai API Next yang belum ada contohnya di repo.
- Error: kode stabil, status HTTP, pesan Indonesia, tes positif dan negatif, tercatat di `docs/ERROR-CODES.md`.
- Uji skema: `npm run docker:test` (hitung `| FAIL`, lalu `npm run docker:down`), bagian bernomor mulai 87.
- Kedaluwarsa bayar online: 30 menit. Batas: 5 pesanan belum lunas per meja, 30 baris, jumlah 1..50.

## Review Focus

1. Tamu mengetuk "Kirim" dua kali: satu pesanan (tes t88, Task 2).
2. Harga, pajak, atau stok berubah saat keranjang terbuka: BK095 atau BK091 (t88, Task 2).
3. Uang masuk untuk pesanan lunas atau batal: `DUPLICATE`, status tetap (t89, Task 2).
4. Nominal webhook berbeda dari baris pembayaran: ditolak, tidak lunas (t89 dan route.test, Task 2 dan 7).
5. Baris item ganda, jumlah 0, atau item merchant lain: BK092 atau BK091 (t88, Task 2).

---

### Task 1: Skema, pengaturan, meja

**Files:** Create `supabase/migrations/20261130000100_table_order_schema.sql`, `20261130000200_table_order_tables.sql`. Modify `supabase/tests/99_verify.sql`, `src/types/database.ts`, `src/lib/routes.ts`.

**Produces:**
- Enum `order_status` (`PLACED, PREPARING, READY, COMPLETED, CANCELLED`), `order_payment_method` (`CASHIER, ONLINE`), `order_payment_state` (`UNPAID, PAID`), `order_payment_status` (`PENDING, PAID, EXPIRED, DUPLICATE`), `order_payment_source` (`GATEWAY, CASHIER`).
- `merchant_settings`: `ordering_enabled`, `order_pay_cashier` (bawaan true), `order_pay_online`, `order_tax_enabled`, `order_tax_name` (`PB1`), `order_tax_rate numeric(5,2)`, `order_tax_inclusive`. CHECK: menyala butuh minimal satu cara bayar; pajak menyala butuh tarif `> 0 and <= 100`; nama 1..20. Trigger: menyalakan fitur butuh paket PRO/STUDIO (BK098); `order_pay_online` butuh koneksi ACTIVE (BK101).
- `dining_tables.qr_token text` unik (32 hex, bawaan acak), `ordering_active bool` bawaan true. `anon` tidak diberi kolom ini.
- Tabel `menu_categories`, `menu_items` (CRUD pemilik lewat RLS; harga `integer` 0..100.000.000; FK gabungan `(category_id, merchant_id)`; `photo_path` dibatasi folder merchant).
- Tabel `orders` (kode `A001` per merchant per hari Jakarta, `access_token` 48 hex, `idempotency_key` unik per merchant, `subtotal`, `tax_*` salinan, `total`, `expires_at` null untuk kasir), `order_items` (salinan nama dan harga), `order_payments` (`reference` unik), `invoices` (nomor unik per merchant, salinan identitas), `merchant_invoice_settings`, `order_counters`, `invoice_counters`. Pemilik hanya `select`; semua tulis lewat RPC. `anon` tanpa hak.
- RPC `bulk_create_tables(p_count int) returns int` (authenticated; 1..100 dan total meja ≤ 100, selain itu BK100; area "Utama", "Utama 2"; nama "Meja N" melanjutkan nomor; `bookable_online=false`; tidak menumpuk meja lama).
- RPC `set_table_ordering(p_table_id uuid, p_active bool)`, `regenerate_table_qr(p_table_id uuid) returns text` (authenticated, hanya milik sendiri, BK099).
- `reserved_usernames` + `meja`, dengan guard `do $$` seperti `20261122000100`. `ROUTES.tableOrders = "/dashboard/pesanan-meja"`, `tableMenu(qr)`, `tableOrderStatus(token)`.

- [ ] Tulis bagian 87 di `99_verify.sql`: `meja` ditolak; anon tidak bisa select 8 tabel baru dan `qr_token`; CHECK pajak tanpa tarif (23514); online tanpa gateway BK101; STARTER BK098; bulk 60 meja lolos tanpa tumpang tindih; bulk 101 BK100; QR merchant lain BK099.
- [ ] `npm run docker:test` gagal di bagian 87.
- [ ] Tulis kedua migration dan tipe. Jalankan ulang: `FAIL` = 0.

### Task 2: Mesin pesanan, pembayaran, invoice (SQL)

**Files:** Create `supabase/migrations/20261130000300_table_order_engine.sql`. Modify `99_verify.sql`, `database.ts`.

**Produces:**
- `order_tax(p_subtotal bigint, p_rate numeric, p_inclusive bool) returns table(tax bigint, total bigint)` immutable.
- `create_table_order(p_qr_token text, p_key uuid, p_items jsonb, p_customer_name text, p_note text, p_method order_payment_method, p_expected_total bigint) returns table(order_id uuid, access_token text)` (service_role). `p_items`: `[{"id","qty","note"}]`. Advisory lock merchant; kunci sama mengembalikan pesanan lama. BK099 token, BK090 fitur mati atau meja nonaktif, BK092 payload, BK091 item habis/hilang/lain merchant, BK093 batas 5, BK094 cara bayar, BK095 total beda.
- `expire_table_orders(p_merchant_id uuid)` (service_role dan dipanggil dari dalam RPC lain): online UNPAID lewat `expires_at` menjadi CANCELLED, pembayaran PENDING menjadi EXPIRED. Pembaca juga memanggilnya.
- `set_order_status(p_order_id uuid, p_status order_status)` (authenticated): hanya maju satu langkah atau CANCELLED sebelum COMPLETED (BK096); online belum lunas tidak bisa PREPARING, belum lunas tidak bisa COMPLETED (BK097); bukan milik sendiri BK099.
- `cancel_order_by_guest(p_token text)` (service_role; hanya PLACED dan UNPAID, BK096).
- `switch_order_payment(p_token text, p_method order_payment_method)` (service_role; UNPAID dan bukan CANCELLED/COMPLETED; ke ONLINE dari kasir tidak memberi `expires_at` pada pesanan, ke CASHIER menghapusnya; BK094, BK096).
- `start_order_payment(p_token text, p_provider payment_provider) returns table(payment_id uuid, reference text, amount bigint, checkout_url text, expires_at timestamptz)` (service_role). Pakai lagi PENDING yang masih hidup dan punya URL; selain itu buat baru, `reference = 'ord_' || replace(order_id::text,'-','') || '_' || n`.
- `settle_order_payment(p_payment_id uuid, p_amount bigint, p_channel text, p_txn text) returns text` (service_role; `'PAID' | 'ALREADY' | 'DUPLICATE'`; nominal beda BK102). Atomik: tandai pembayaran, pesanan `PAID`, `expires_at` null, terbitkan invoice.
- `mark_order_paid_cashier(p_order_id uuid, p_channel text)` (authenticated; kanal `TUNAI|KARTU|QRIS_KASIR|TRANSFER|LAINNYA`; sudah lunas atau batal BK096), memanggil fungsi pelunasan yang sama.

- [ ] Bagian 88 (pesan): total pajak mati, ditambahkan (85000, 10 → 8500, 93500), termasuk (→ 7727, 85000); idempoten; setiap kode BK090..BK095 positif dan negatif; item merchant lain.
- [ ] Bagian 89 (status dan bayar): transisi sah dan mundur; BK097; lunas dua kali → ALREADY; batal lalu bayar → DUPLICATE; lunas kasir lalu referensi gateway → DUPLICATE; nominal beda BK102; invoice `INV-YYYYMM-0001` lalu `0002`; ubah pengaturan tidak mengubah invoice lama; kedaluwarsa 30 menit.
- [ ] `docker:test` gagal, tulis migration, ulangi sampai `FAIL` = 0.

### Task 3: Logika murni TypeScript

**Files:** Create `src/lib/orders/{totals,errors,status}.ts` + `.test.ts`, `src/lib/validations/table-order.ts` + `.test.ts`.

**Produces:** `orderTotals(subtotal: number, tax: TaxConfig | null): {tax: number; total: number}` (tabel kasus sama dengan t88); `mapOrderError(code): {status: number; message: string}`; `nextStatus(order): OrderStatus | null`, `STATUS_LABEL`; skema `placeOrderSchema`, `orderingSettingsSchema`, `menuItemSchema`, `menuCategorySchema`, `invoiceSettingsSchema` (awalan `^[A-Z0-9]{2,8}$`).

- [ ] Tes dulu, lihat gagal, implementasi, `npm run test:unit` hijau.

### Task 4: Dashboard pengaturan, menu, meja, QR

**Files:** Create `src/app/dashboard/pesanan-meja/{page,actions,menu-tab,tables-tab,settings-tab}.tsx/ts`, `cetak/page.tsx`. Modify `app-sidebar.tsx`, `mobile-nav.tsx` bila perlu, `dashboard/layout.tsx`, `dashboard/queries.ts`.

**Produces:** tab lewat `?tab=pesanan|menu|meja|pengaturan`; nav "Pesanan meja" bila kategori usaha restoran/kuliner atau `ordering_enabled`; QR dibuat di server dengan `qrcode` dari `NEXT_PUBLIC_APP_URL`; foto menu di `{merchant_id}/menu/` mengikuti pola unggah dan kebijakan Storage yang ada (tambah kebijakan bila folder dibatasi).

- [ ] Server action memetakan kode lewat `mapOrderError`. Verifikasi: `npm run typecheck`, browser (buat meja, menu, cetak).

### Task 5: Halaman tamu, API, papan pesanan, bayar kasir

**Files:** Create `src/app/meja/[qr]/{page,menu-view}.tsx`, `src/app/meja/status/[token]/{page,status-view}.tsx`, `src/app/api/meja/[qr]/pesan/route.ts` + `.test.ts`, `src/app/api/meja/status/[token]/route.ts` (GET status, POST `{action:"cancel"|"cashier"|"pay"}`) + `.test.ts`, `src/app/dashboard/pesanan-meja/{board,orders-query}.tsx/ts`, `src/lib/orders/load.ts`. Modify `src/app/robots.ts`, `src/lib/monitoring/scrub.ts` + tes, migration rate limit bila `check_booking_rate_limit` tidak bisa dipakai ulang.

**Produces:** seam `handlePlaceOrder(qr, body, ipHash, deps)`; body ≤ 8 KB lewat `readBodyText`; rate limit per hash IP; tema lewat `resolveTheme()` + `themeToCssVars()`; polling 7 detik (tamu) dan 5 detik (papan, lewat `router.refresh()`), berhenti saat tab tersembunyi; bunyi dengan tombol aktifkan; tidak ada pixel.

- [ ] Tes route: 201, 400 payload, 404 BK099, 409 BK091, 429, teks Postgres tidak bocor.
- [ ] Verifikasi browser di stack Supabase lokal: pesan, proses, siap, tandai lunas, selesai.

### Task 6: Invoice

**Files:** Create `src/components/orders/invoice-view.tsx`, `src/app/meja/status/[token]/invoice/page.tsx`, `src/app/dashboard/pesanan-meja/invoice/{page.tsx,[id]/page.tsx}`. Modify `settings-tab.tsx`, `actions.ts`, `src/app/dashboard/settings/ekspor` (sertakan menu, pesanan, pembayaran, invoice).

**Produces:** invoice dirender hanya dari salinan di baris `invoices` + `order_items`; gaya cetak; daftar dengan `?q=` nomor atau referensi pembayaran.

- [ ] Verifikasi browser: ubah pengaturan, invoice lama tetap.

### Task 7: Bayar online

**Files:** Modify `src/lib/payments/{types,midtrans,xendit,webhook-status}.ts` + tes, `src/app/api/webhooks/[provider]/route.ts` + `route.test.ts`, `provider-card.tsx`. Create `src/lib/orders/checkout.ts`, `src/lib/orders/webhook.ts` + tes.

**Produces:** `createCheckout({reference, amount, environment, credential, notificationUrl?, returnUrl, expiresInMinutes}): Promise<{checkoutUrl: string; transactionId: string | null}>` pada `PaymentProviderAdapter`. Webhook: referensi berawalan `ord_` masuk `handleOrderWebhook`; signature merchant pemilik baris `order_payments`; nominal dikirim ke `settle_order_payment`; BK102 dibalas 200 dan dicatat. Jalur booking tidak berubah. Kegagalan gateway: pesan `chargeFailureMessage`, kesehatan koneksi dicatat.

- [ ] **Sebelum kode:** baca dokumentasi resmi Midtrans Snap dan Xendit Invoice (endpoint, kedaluwarsa, panjang order_id, header notifikasi, bentuk webhook dan status). Catat temuan dan URL di `docs/DECISIONS.md`. Bila berbeda dari rencana, laporkan.
- [ ] Tes adapter dengan `fetch` palsu dan tes webhook (signature salah 401, nominal beda, duplikat). Uji sandbox sungguhan butuh kunci pemilik: tandai belum diuji bila tidak ada.

### Task 8: Dokumen dan verifikasi akhir

**Files:** `docs/ERROR-CODES.md` (BK090..BK102), `docs/DECISIONS.md` bagian 44, `docs/FSD.md`, `AGENTS.md` bagian Status, `src/lib/guide/content.ts` (butir panduan; kunci halaman baru hanya bila perlu migration `tours_seen`).

- [ ] `npm run check` hijau; `docker:test` `FAIL` = 0; `graphify update .`.
- [ ] Tinjau diff sendiri untuk keamanan: setiap query admin terfilter `merchant_id`, tidak ada token di log.
