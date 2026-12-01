# Pilihan metode bayar dan checkout aman saat ramai: rencana implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pelanggan memilih metode bayar (QRIS, VA, dompet digital, kartu, gerai) seperti marketplace, merchant mengatur metode dan metode utama, dan checkout tetap benar saat banyak pembayaran bersamaan.

**Architecture:** Satu baris `booking_payments` per kode bayar, dibuat dan dilunasi hanya lewat RPC `security definer` di bawah kunci merchant dengan `lock_timeout`. Panggilan gateway selalu di luar transaksi, dengan batas waktu. Adapter Midtrans dan Xendit mendapat `createCharge(method)` dan `cancelCharge`; webhook menemukan baris lewat `reference`, memverifikasi ulang ke gateway memakai id yang disimpan, lalu `settle_booking_payment`.

**Tech Stack:** Next.js 16.4.6 App Router, Supabase Postgres (RLS, RPC), zod 4, `node:test` lewat tsx, Node `pg` untuk suite konkurensi.

**Spec:** `docs/superpowers/specs/2026-12-02-metode-bayar-design.md`. Audit: `docs/superpowers/security/2026-12-02-checkout-concurrency-audit.md`. Papan desain (mengikat untuk teks dan tata letak): `docs/design/pembayaran/Main.dc.html` (pelanggan), `Pengaturan.dc.html` (merchant), `Sistem.dc.html`.

## Global Constraints

- Baca `AGENTS.md` dan `CLAUDE.md` di root lebih dulu; semua aturannya mengikat (empat klien Supabase, migration baru saja, REVOKE tabel baru, grant per kolom, fungsi tertutup default, `src/types/database.ts` ikut diperbarui dengan `type`, setiap error dipetakan dan dicatat di `docs/ERROR-CODES.md`, teks UI dan komentar berbahasa Indonesia).
- Katalog metode, persis dan berurutan: `qris, va_bca, va_bni, va_bri, va_mandiri, va_permata, gopay, shopeepay, dana, ovo, card, alfamart, indomaret`. TS dan SQL identik.
- Midtrans mendukung semua kecuali `dana`, `ovo`. Xendit mendukung semua kecuali `gopay`.
- Inline (tampil di halaman Marky): `qris`, `va_*`, `gopay`, `shopeepay`, `dana`, `ovo`. Halaman gateway: `card`, `alfamart`, `indomaret`.
- Merchant lama dan baru: `payment_methods = {qris}`, `default_payment_method = null`. Perilaku merchant `{qris}` tidak berubah (peluncuran senyap).
- `lock_timeout = '3s'` pada setiap fungsi yang mengambil `pg_advisory_xact_lock`. SQLSTATE `55P03` dipetakan ke HTTP 503, kode `BUSY`, pesan "Sedang ramai, coba lagi sebentar."
- Batas waktu fetch pembuatan charge, checkout, dan pembatalan di gateway: `AbortSignal.timeout(15_000)`. Baris `CREATING` lebih tua dari 30 detik dianggap gagal.
- Masa tenggang pembayaran: 5 menit setelah `expires_at`, hanya untuk booking `PENDING`. QR dan kode tetap berakhir di `expires_at`.
- Referensi kode bayar booking: `bkp_` + 32 hex id booking tanpa tanda hubung + `_` + nomor percobaan (maks 50 karakter). Percobaan maksimal 20 per booking.
- Kode galat baru: BK109 metode tidak tersedia (409), BK110 nominal di luar batas metode (409), BK111 pembayaran sedang disiapkan (409, booking dan pesanan meja), BK112 terlalu banyak percobaan bayar (429), BK113 booking tidak bisa dibayar (409), BK114 pengaturan metode tidak valid (galat form). Pesan Indonesia di `docs/ERROR-CODES.md`, ditulis oleh task yang memperkenalkannya.
- Migration: `20261204000100` sampai `20261204000400`, nama seperti di tiap task. Bagian `99_verify.sql`: 98, 99, 100, 101 sesuai task.
- Tanpa Supabase CLI. Tes DB: `npm run docker:test` di latar, tunggu "Selesai. Baris diawali FAIL", `grep -cE '\|[[:space:]]+FAIL' <log>` harus 0, lalu `npm run docker:down`. Jangan dua run paralel. Jangan dua `npm run check` paralel.
- Unit test: `npx tsx --conditions=react-server --test <file>`.
- Jangan mencetak kunci atau token. Tidak ada data kartu yang disentuh Marky.

## Review Focus

1. Pelanggan sudah membayar kode lama lalu memilih metode lain sebelum webhook tiba: kode lama tetap melunasi booking, kode baru kedaluwarsa. Tes: Task 2 (`99_verify` 99.x "kode digantikan tetap lunas"), Task 8 (webhook pada baris SUPERSEDED), Task 12 (S19).
2. Pembayaran tiba di masa tenggang atau setelah booking dibatalkan: di masa tenggang booking jadi PAID; setelahnya `late_paid_at` terisi dan merchant melihat "Kembalikan dana". Tes: Task 2 (grace dan LATE), Task 8 (webhook booking CANCELLED), Task 10 (tampilan).
3. Merchant ganti gateway sehingga metode tersimpan tidak didukung: pelanggan tidak pernah ditawari metode yang tidak didukung; bila tidak tersisa satu pun, QRIS dipakai. Tes: Task 1 (`availableMethods` fallback), Task 9 (Pengaturan menampilkan nonaktif dengan alasan).
4. Gateway menolak karena kanal belum aktif di akun merchant: metode itu disembunyikan untuk merchant tersebut, koneksi tidak ditandai rusak, pelanggan diminta memilih metode lain. Tes: Task 5 dan 6 (`isChannelInactive`), Task 7 (route memanggil `mark_method_unavailable`, tidak memanggil `recordChargeRejection`).
5. Ketuk "Bayar" dua kali atau dua tab dengan metode sama: satu charge gateway saja. Tes: Task 2 (reuse PENDING, BK111 untuk CREATING segar), Task 7 (route), Task 12 (S20).

---

### Task 1: Katalog metode dan pengaturan merchant (skema + modul murni)

**Files:**
- Create: `supabase/migrations/20261204000100_payment_methods.sql`
- Create: `src/lib/payments/methods.ts`, `src/lib/payments/methods.test.ts`
- Modify: `src/types/database.ts` (MerchantSettings, tabel `payment_method_limits`)
- Modify: `supabase/tests/99_verify.sql` (bagian 98)

**Interfaces:**
- Produces (SQL): `public.payment_method_catalog() returns text[]` (immutable, urutan katalog); tabel `public.payment_method_limits(provider public.payment_provider, method text, min_amount bigint, max_amount bigint, primary key (provider, method))`; kolom `merchant_settings.payment_methods text[] not null default '{qris}'`, `default_payment_method text null`, `unavailable_methods text[] not null default '{}'`; `public.mark_method_unavailable(p_merchant_id uuid, p_method text) returns void` (service_role saja, menambah ke `unavailable_methods` tanpa duplikat).
- Produces (TS, `src/lib/payments/methods.ts`, tanpa `server-only` agar bisa diimpor klien):
  - `PAYMENT_METHODS` (readonly tuple katalog), `type PaymentMethod`
  - `type MethodGroup = "QRIS" | "VA" | "EWALLET" | "HOSTED"`
  - `METHOD_INFO: Record<PaymentMethod, { label: string; group: MethodGroup; inline: boolean }>` (label persis dari papan `Main`)
  - `PROVIDER_METHODS: Record<PaymentProvider, readonly PaymentMethod[]>`
  - `type MethodLimit = { provider: PaymentProvider; method: string; min_amount: number; max_amount: number }`
  - `isPaymentMethod(value: unknown): value is PaymentMethod`
  - `availableMethods(input: { enabled: readonly string[]; unavailable: readonly string[]; provider: PaymentProvider | null; amount: number; limits: readonly MethodLimit[] }): PaymentMethod[]`: urutan katalog; metode harus aktif, tidak di `unavailable`, didukung provider, nominal dalam batas. Bila hasilnya kosong padahal provider ada dan QRIS didukung serta nominal dalam batas QRIS, kembalikan `["qris"]` (Review Focus 3). Provider null: `[]`.
  - `initialMethod(input: { available: readonly PaymentMethod[]; defaultMethod: string | null }): PaymentMethod | null`: default bila ada di `available`; selain itu satu-satunya metode bila `available.length === 1`; selain itu null.

- [ ] **Step 1: Tes gagal** di `methods.test.ts`: `PAYMENT_METHODS` sama persis dengan daftar katalog di Global Constraints; `PROVIDER_METHODS.MIDTRANS` tanpa `dana`/`ovo`, `XENDIT` tanpa `gopay`; `availableMethods` (a) `{qris, va_bca}` aktif, Xendit, nominal 50_000 → `["qris","va_bca"]`; (b) nominal di bawah `min_amount` VA → `["qris"]`; (c) `enabled: ["gopay"]`, provider XENDIT → `["qris"]` (fallback); (d) `unavailable: ["va_bca"]` menyingkirkannya; (e) provider null → `[]`. `initialMethod`: default ada → default; default tidak tersedia dan dua metode → null; satu metode → metode itu.
- [ ] **Step 2:** `npx tsx --conditions=react-server --test src/lib/payments/methods.test.ts` → FAIL (modul belum ada).
- [ ] **Step 3: Implementasikan `methods.ts`.** Batas min/maks tidak ditulis di TS: dibaca dari tabel (`MethodLimit[]`).
- [ ] **Step 4: Migration.** `payment_method_catalog()`; tabel limits dengan REVOKE ALL dari anon dan authenticated, RLS aktif tanpa policy, `grant select` ke service_role; seed satu baris per pasangan (provider, metode) di `PROVIDER_METHODS`. Nilai min/maks dari dokumen resmi Midtrans dan Xendit, URL sumber ditulis sebagai komentar per kelompok; bila dokumen tidak tegas, pilih min lebih tinggi dan maks lebih rendah. QRIS tetap Rp1.500 sampai Rp10.000.000 (sama dengan `src/lib/booking/payment-mode.ts`). Kolom `merchant_settings` dengan CHECK `cardinality(payment_methods) >= 1 and payment_methods <@ public.payment_method_catalog()`, `default_payment_method is null or default_payment_method = any(payment_methods)`, `unavailable_methods <@ public.payment_method_catalog()`. `grant select (payment_methods, default_payment_method, unavailable_methods)` dan `grant update (payment_methods, default_payment_method, unavailable_methods)` ke authenticated, mengikuti pola grant per kolom yang ada (`20261130000100_table_order_schema.sql:47`). `mark_method_unavailable` execute hanya service_role.
- [ ] **Step 5: `99_verify.sql` bagian 98**: katalog sama dengan 13 nilai berurutan; pasangan di limits sama dengan matriks (Midtrans 11, Xendit 12); CHECK menolak `{}`, `{bitcoin}`, default di luar daftar; `anon` dan `authenticated` tidak bisa SELECT limits; `authenticated` tidak bisa EXECUTE `mark_method_unavailable`; fungsi itu tidak menggandakan nilai.
- [ ] **Step 6:** unit test PASS; `npm run docker:test` 0 FAIL.
- [ ] **Step 7: Commit** "Tambah katalog metode bayar dan pengaturannya".

### Task 2: `booking_payments`, RPC bayar, masa tenggang, reaper (F1, F9, F10, P1 sampai P3)

**Files:**
- Create: `supabase/migrations/20261204000200_booking_payments.sql`
- Modify: `src/types/database.ts`, `supabase/tests/99_verify.sql` (bagian 99), `src/app/api/cron/cancel-unpaid/route.ts`, `docs/ERROR-CODES.md` (BK109 sampai BK113)

**Interfaces:**
- Consumes: Task 1 (`payment_method_catalog`, `payment_method_limits`, kolom `merchant_settings`).
- Produces (SQL, semua `security definer`, `set search_path = ''`, execute hanya service_role):
  - Tabel `booking_payments` (kolom spec plus `status` termasuk `DUPLICATE`, `created_at`, `updated_at`); `reference` unik, `char_length <= 50`; `amount bigint > 0`; indeks `(booking_id, created_at desc)` dan parsial pada status `CREATING|PENDING|SUPERSEDED`. REVOKE ALL dari anon dan authenticated; RLS select untuk pemilik (`(select auth.uid()) = merchant_id`), `grant select` per kolom ke authenticated untuk semua kolom kecuali `gateway_txn`.
  - `bookings.payment_method text` (CHECK katalog), `bookings.late_paid_at timestamptz`; select ke authenticated mengikuti grant kolom bookings yang ada; tidak ada grant update.
  - `start_booking_payment(p_booking_id uuid, p_method text, p_provider public.payment_provider, p_hold_until timestamptz) returns table(payment_id uuid, reference text, status text, amount bigint, display jsonb, expires_at timestamptz, superseded jsonb)`. Urutan: kunci merchant (`pg_advisory_xact_lock(hashtext(merchant::text))`), booking `for update`. Tolak BK113 bila bukan `PENDING` atau `expires_at < now() + 60 detik`. BK109 bila metode tidak aktif, ada di `unavailable_methods`, atau pasangan (provider, metode) tidak ada di limits. BK110 bila `round(amount_due_now)` di luar batas. Baris `PENDING` metode dan provider sama yang `expires_at > now() + 60 detik`: kembalikan (status `PENDING`). Baris `CREATING` lebih muda dari 30 detik: BK111; yang lebih tua jadi `FAILED`. Percobaan ke-21: BK112. Baris `PENDING` lain jadi `SUPERSEDED` dan dikembalikan di `superseded` sebagai `[{payment_id, reference, method, provider, gateway_txn}]`. Sisip baris `CREATING` dengan `expires_at = least(booking.expires_at, p_hold_until)`, perpendek `bookings.expires_at` ke nilai itu.
  - `complete_booking_payment(p_payment_id uuid, p_display jsonb, p_txn text) returns boolean`: booking lalu pembayaran `for update`; true hanya bila baris masih `CREATING` dan booking masih `PENDING`: baris jadi `PENDING`, booking `payment_provider`, `payment_reference`, `payment_url` (`display->>'qrString'`, atau `display->>'url'`, atau penanda `'method:'||method` agar `payment_url` tidak null) diisi. Selain itu baris jadi `FAILED` dan false (F10).
  - `fail_booking_payment(p_payment_id uuid) returns void`: `CREATING` jadi `FAILED`.
  - `settle_booking_payment(p_payment_id uuid, p_amount bigint, p_txn text) returns text`: kunci merchant, booking `for update`, pembayaran `for update`. Pembayaran `PAID` → `'ALREADY'`, `DUPLICATE` → `'DUPLICATE'`. Nominal beda → raise BK102. Booking `PENDING` → booking `PAID`, `paid_at`, `payment_method`, `payment_reference`; pembayaran `PAID`, `paid_at`, `gateway_txn = coalesce(p_txn, gateway_txn)`; baris lain booking itu yang `CREATING|PENDING|SUPERSEDED` jadi `EXPIRED`; `'PAID'`. Booking `PAID` → pembayaran `DUPLICATE`, `late_paid_at = now()`; `'DUPLICATE'`. Booking lain (CANCELLED dan seterusnya) → pembayaran `DUPLICATE`, `late_paid_at = now()`; `'LATE'`. Menerima baris berstatus `PENDING`, `SUPERSEDED`, `EXPIRED`, `FAILED`, `CREATING` (uang yang terverifikasi selalu dicatat).
  - `booking_holds_slot`: `PAID|CONFIRMED`, atau `PENDING` dengan `expires_at > now() - interval '5 minutes'`, atau `REQUESTED` dengan `expires_at > now()`.
  - `reap_expired_bookings_for(uuid)` dan `reap_expired_bookings()`: `PENDING` dibatalkan hanya bila `expires_at <= now() - interval '5 minutes'`, `REQUESTED` tetap `<= now()`; keduanya `where id in (select id ... order by id for update skip locked)` (F9). Pembatalan juga mengubah baris `booking_payments` `CREATING|PENDING|SUPERSEDED` booking itu jadi `EXPIRED`.
  - Backfill: satu baris `booking_payments` status `PENDING`, method `qris`, untuk setiap booking `PENDING` yang punya `payment_reference` dan `payment_provider`.
- Produces (TS): route cron memanggil `admin.rpc("reap_expired_bookings")` dan memakai angka kembaliannya sebagai `cancelledCount`, menggantikan UPDATE inline.

- [ ] **Step 1: `99_verify.sql` bagian 99 (tulis dulu)**: hak akses (anon dan authenticated tidak bisa EXECUTE keempat RPC; merchant A tidak bisa SELECT baris merchant B); `start` mengembalikan baris yang sama untuk metode yang sama; metode lain menandai lama `SUPERSEDED`; BK109, BK110, BK111, BK112, BK113 masing-masing dengan baris uji yang hanya memicu satu aturan; `complete` false setelah booking dibatalkan; `settle` → `PAID` sekali lalu `ALREADY`; kode digantikan tetap lunas dan kode baru jadi `EXPIRED`; settle setelah booking `PAID` → `DUPLICATE` plus `late_paid_at`; settle pada booking `CANCELLED` → `LATE` plus `late_paid_at`, booking tetap `CANCELLED`; nominal beda → BK102; `booking_holds_slot('PENDING', now() - interval '4 minutes')` true, `'6 minutes'` false; reaper tidak membatalkan `PENDING` 4 menit lewat, membatalkan 6 menit lewat, dan mengedaluwarsakan baris pembayarannya; backfill membuat baris untuk booking PENDING lama.
- [ ] **Step 2:** `npm run docker:test` → bagian 99 FAIL (fungsi belum ada).
- [ ] **Step 3: Migration** sesuai Interfaces. Salin badan reaper dari definisi terakhir (lihat CLAUDE.md). Tambah `set lock_timeout = '3s'` pada `start_booking_payment` dan `settle_booking_payment`.
- [ ] **Step 4:** route cron memakai RPC; tes route yang ada tetap lulus.
- [ ] **Step 5:** `docs/ERROR-CODES.md`: BK109 sampai BK113 (pesan: BK109 "Metode pembayaran ini tidak tersedia. Pilih metode lain.", BK110 "Nominal pesanan di luar batas metode ini. Pilih metode lain.", BK111 "Pembayaran sedang disiapkan, coba lagi sebentar.", BK112 "Terlalu banyak percobaan pembayaran. Hubungi merchant.", BK113 "Booking ini tidak sedang menunggu pembayaran.").
- [ ] **Step 6:** `npm run docker:test` 0 FAIL; `npx tsc --noEmit` bersih.
- [ ] **Step 7: Commit** "Catat setiap kode bayar booking dan beri masa tenggang".

### Task 3: Kunci idempoten `POST /api/bookings` (F8)

**Files:**
- Create: `supabase/migrations/20261204000300_booking_idempotency.sql`
- Modify: `src/app/api/bookings/route.ts` (+ tesnya bila ada, kalau tidak buat `route.test.ts` lewat seam `handleBooking`), `src/app/[username]/booking-flow.tsx`, `src/types/database.ts`, `supabase/tests/99_verify.sql` (bagian 100)

**Interfaces:**
- Produces: kolom `bookings.idempotency_key uuid null`, indeks unik `(merchant_id, idempotency_key) where idempotency_key is not null`; `create_booking(..., p_idempotency_key uuid default null)` (parameter terakhir). Setelah kunci merchant: bila ada booking dengan kunci sama dan `created_at > now() - interval '24 hours'`, kembalikan baris itu tanpa perubahan. Definisi baru memuat `set lock_timeout = '3s'`. Hapus tanda tangan lama lewat `drop function` agar tidak ada dua overload.
- Produces (route): header `Idempotency-Key` divalidasi UUID; bukan UUID → diabaikan (null). Booking yang dikembalikan replay: bila `status = 'PENDING'`, route tidak membuat charge baru (Task 7 memakai `startBookingPayment` yang reuse).
- Produces (klien): `booking-flow.tsx` membuat `crypto.randomUUID()` sekali per isi formulir (direset saat slot, layanan, atau data pelanggan berubah) dan mengirimnya di header.

- [ ] **Step 1:** bagian 100 di `99_verify.sql`: dua panggilan dengan kunci sama mengembalikan id sama dan hanya satu baris; kunci sama di merchant lain membuat baris baru; tanpa kunci tetap membuat baris baru (tanpa bentrok slot pada mode STUDIO dua staf). Tes route: header UUID diteruskan sebagai `p_idempotency_key`, header rusak menjadi null.
- [ ] **Step 2:** jalankan, FAIL.
- [ ] **Step 3:** migration (salin badan `create_booking` dari definisi terakhir, `grep -l "function public.create_booking(" supabase/migrations/* | sort | tail -1`), route, klien.
- [ ] **Step 4:** unit test dan `npm run docker:test` 0 FAIL.
- [ ] **Step 5: Commit** "Jadikan pembuatan booking idempoten".

### Task 4: Pengerasan konkurensi SQL (F3 dan F4 sisi SQL, F6, F7, F11) dan pemetaan 55P03

**Files:**
- Create: `supabase/migrations/20261204000400_checkout_concurrency.sql`
- Modify: `src/lib/booking/errors.ts`, `src/lib/orders/errors.ts`, tesnya, `supabase/tests/99_verify.sql` (bagian 101), `docs/ERROR-CODES.md` (55P03, BK111 untuk pesanan meja)

**Interfaces:**
- Produces: setiap fungsi `public` yang definisinya memanggil `pg_advisory_xact_lock` punya `lock_timeout=3s` di `proconfig` (pakai `alter function ... set lock_timeout = '3s'`, tanpa menyalin badan). `check_booking_rate_limit`, `check_voucher_rate_limit`, `check_event_rate_limit` mengambil `pg_advisory_xact_lock(hashtext('<nama>:' || kunci))` sebagai pernyataan pertama (salin badan). `check_event_rate_limit` dan `check_table_order_rate_limit` tidak lagi memangkas; pemangkasan pindah ke `reap_expired_bookings()` (yang dipanggil cron harian). Indeks `order_attempts (created_at)`. `start_order_payment`: BK096 bila `v_order.expires_at < now() + interval '2 minutes'`; BK111 bila ada baris `PENDING` provider sama dengan `checkout_url is null` dan `created_at > now() - interval '30 seconds'`.
- Produces (TS): `mapPublicBookingError("55P03")` dan `mapOrderError("55P03")` → `{ status: 503, message: "Sedang ramai, coba lagi sebentar." }` dengan kode `BUSY`; BK111 di `mapOrderError` → 409 dengan pesan BK111.

- [ ] **Step 1:** bagian 101: kueri `pg_proc` yang menghitung fungsi berisi `pg_advisory_xact_lock` tanpa `lock_timeout` di `proconfig` harus 0 (tes struktural, menjaga fungsi baru di masa depan); rate limit masih menolak percobaan keempat; `start_order_payment` BK096 saat sisa 1 menit, BK111 untuk ketukan kedua; tes unit pemetaan 55P03.
- [ ] **Step 2:** jalankan, FAIL.
- [ ] **Step 3:** migration dan pemetaan.
- [ ] **Step 4:** PASS semua.
- [ ] **Step 5: Commit** "Batasi tunggu kunci dan serialkan batas laju".

### Task 5: Adapter Midtrans untuk semua metode

**Files:**
- Modify: `src/lib/payments/types.ts`, `src/lib/payments/midtrans.ts`, `src/lib/payments/errors.ts`
- Create: `src/lib/payments/midtrans-methods.ts`, `src/lib/payments/midtrans-methods.test.ts`
- Modify: `src/lib/payments/midtrans.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  - `type PaymentDisplay = { kind: "qr"; qrString: string } | { kind: "va"; bank: string; number: string; billerCode?: string } | { kind: "wallet"; deeplink: string | null; qrString: string | null; pushedTo?: string } | { kind: "redirect"; url: string }`
  - `type ChargeParams = { reference: string; method: PaymentMethod; amount: number; environment: PaymentEnvironment; credential: string; expiresAt: string; notificationUrl?: string; returnUrl: string; customerName: string; customerPhone: string; description: string }`
  - `type Charge = { provider: PaymentProvider; reference: string; transactionId: string | null; display: PaymentDisplay }`
  - `type CancelParams = { reference: string; transactionId: string | null; method: PaymentMethod; environment: PaymentEnvironment; credential: string }`
  - `PaymentProviderAdapter` bertambah `createCharge(params: ChargeParams): Promise<Charge>` dan `cancelCharge(params: CancelParams): Promise<"CANCELLED" | "UNSUPPORTED">` (melempar pada gangguan jaringan atau 5xx).
- Produces (`errors.ts`): `isChannelInactive(error: unknown): boolean` (Midtrans `status_code` 402 atau pesan "not activated"; Xendit kode dari Task 6).
- Produces (`midtrans-methods.ts`, murni): `midtransChargeBody(params: ChargeParams, nowMs: number): Record<string, unknown>` dan `midtransDisplay(method: PaymentMethod, body: Record<string, unknown>): PaymentDisplay` (melempar `ChargeRejectedError` bila bidang wajib kosong).
- Perilaku: `qris` lewat jalur `createQrisCharge` yang ada; `va_bca|va_bni|va_bri` Core API `bank_transfer` (`va_numbers[0]`), `va_permata` (`permata_va_number`), `va_mandiri` `echannel` (`biller_code` jadi `billerCode`, `bill_key` jadi `number`), `gopay` (aksi `deeplink-redirect` dan `generate-qr-code`), `shopeepay` (aksi `deeplink-redirect`), semua dengan `custom_expiry` yang ada; `card|alfamart|indomaret` lewat Snap dengan `enabled_payments` satu nilai (`credit_card`, `alfamart`, `indomaret`), menit dibulatkan ke BAWAH, minimal 1 (F3) → `{kind:"redirect"}`. `cancelCharge`: `POST /v2/{reference}/expire` (berlaku untuk Core API dan Snap); 404 → `"CANCELLED"` (transaksi tidak pernah dibuat). Semua fetch pembuatan dan pembatalan memakai `AbortSignal.timeout(15_000)` (F5), termasuk `createQrisCharge` dan `createCheckout` yang ada.
- Sumber: dokumen resmi Midtrans Core API dan Snap, URL dicatat di komentar di atas setiap pembentuk body.

- [ ] **Step 1:** tes gagal di `midtrans-methods.test.ts`: body tiap metode (payment_type, `bank_transfer.bank`, `echannel.bill_info1`, `enabled_payments`, `custom_expiry`), parsing display dari contoh jawaban dokumen resmi, jawaban tanpa nomor VA → `ChargeRejectedError`. Di `midtrans.test.ts`: `cancelCharge` memanggil `/v2/<ref>/expire` dengan Basic auth, 404 → `"CANCELLED"`; fetch menerima `signal`; Snap 90 detik → `duration: 1`; `isChannelInactive` untuk 402.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementasi.
- [ ] **Step 4:** PASS, `npx tsc --noEmit` (adapter Xendit sementara boleh melempar `"belum didukung"` untuk `createCharge`/`cancelCharge` sampai Task 6, agar tipe lulus).
- [ ] **Step 5: Commit** "Tagih semua metode lewat Midtrans".

### Task 6: Adapter Xendit untuk semua metode, verifikasi permintaan bayar

**Files:**
- Create: `src/lib/payments/xendit-methods.ts`, `src/lib/payments/xendit-methods.test.ts`
- Modify: `src/lib/payments/xendit.ts`, `src/lib/payments/xendit.test.ts`, `src/lib/payments/verify-payment.ts`, `src/lib/payments/verify-payment.test.ts`, `src/lib/payments/errors.ts`

**Interfaces:**
- Consumes: tipe Task 5.
- Produces: `xenditChargeRequest(params: ChargeParams): { path: string; headers: Record<string, string>; body: Record<string, unknown> }`, `xenditDisplay(method, body): PaymentDisplay`, `xenditTransactionId(method, body): string`.
- Perilaku: `qris` jalur QR yang ada (transactionId = qr id); `va_*` dan `shopeepay|dana|ovo` lewat Xendit Payment Requests API (cek versi dan bentuk di dokumen resmi docs.xendit.co; catat URL), `reference_id = reference`, `amount`, `currency: "IDR"`, VA sekali pakai bernominal tepat dengan `expires_at` dibulatkan ke bawah, OVO memakai `customerPhone` dinormalisasi ke `+62` dan display `{kind:"wallet", deeplink:null, qrString:null, pushedTo:<nomor tersamar>}`, lainnya tautan aplikasi; `card|alfamart|indomaret` lewat Invoice dengan `payment_methods` satu nilai (`CREDIT_CARD`, `ALFAMART`, `INDOMARET`) → `{kind:"redirect"}`. transactionId = id permintaan bayar atau id invoice. `cancelCharge`: invoice → `POST /invoices/{id}/expire!`; QR → `"UNSUPPORTED"`; permintaan bayar → endpoint pembatalan bila dokumen menyediakannya, selain itu `"UNSUPPORTED"`. Timeout 15 detik pada semua fetch pembuatan dan pembatalan.
- Produces (`verify-payment.ts`): `verifyXenditPayment` menerima `kind: "qr" | "invoice" | "payment_request"`; `payment_request` → `GET` permintaan bayar, PAID bila `SUCCEEDED`, reference = `reference_id`. `isChannelInactive` mengenali kode Xendit untuk kanal belum aktif (dari dokumen).

- [ ] **Step 1:** tes gagal: body tiap metode, normalisasi nomor OVO (`0812...` → `+62812...`), display tiap metode dari contoh dokumen, invoice `payment_methods`, `cancelCharge` per jenis, `verifyXenditPayment` kind `payment_request` (SUCCEEDED → PAID dengan nominal; PENDING; 404 → FAILED; nominal kosong → BK107).
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS + `npx tsc --noEmit`.
- [ ] **Step 5: Commit** "Tagih semua metode lewat Xendit".

### Task 7: Layanan bayar booking dan rute bayar

**Files:**
- Create: `src/lib/payments/booking-payment.ts`, `src/lib/payments/booking-payment.test.ts`
- Modify: `src/app/api/pesanan/[token]/bayar/route.ts` (seam `handlePay(token, body, deps)`), buat `route.test.ts`; `src/app/api/bookings/route.ts` dan tesnya; `src/lib/payments/charge-booking.ts` (`chargeBooking` dihapus setelah semua pemanggil pindah; `findChargeProvider` dan `chargeFailureMessage` tetap); `src/lib/booking/pay-request.ts` (`payDecision` dihapus bila tidak dipakai lagi)

**Interfaces:**
- Consumes: Task 1 (`availableMethods`, `initialMethod`), Task 2 (RPC), Task 5 dan 6 (`createCharge`, `cancelCharge`, `isChannelInactive`).
- Produces:
  - `type PaymentView = { paymentId: string; method: PaymentMethod; status: "PENDING"; display: PaymentDisplay; expiresAt: string; amount: number }`
  - `type StartPaymentResult = { ok: true; payment: PaymentView } | { ok: false; status: number; code: string; message: string }`
  - `startBookingPayment(admin: SupabaseClient<Database>, input: { bookingId: string; merchantId: string; method: PaymentMethod; provider: PaymentProvider; holdUntil: string; customerName: string; customerPhone: string; accessToken: string }, deps?: { getAdapter; loadMerchantCredential; now: () => number }): Promise<StartPaymentResult>`. Alur: `start_booking_payment`; status `PENDING` → kembalikan langsung; `CREATING` → kredensial, `assertChargeAllowed`, `createCharge`, `complete_booking_payment`; false → `cancelCharge` kode baru (best effort) dan BK113. Galat RPC berkode BK atau 55P03 → dipetakan. Kegagalan charge → `fail_booking_payment`; `isChannelInactive` → `mark_method_unavailable`, BK109, TANPA `recordChargeRejection`; `ChargeRejectedError` lain → `recordChargeRejection` (perilaku lama); pesan lewat `chargeFailureMessage` dengan kata "QRIS" diganti nama metode. Setelah sukses: `cancelCharge` untuk setiap baris `superseded` lewat `after()` yang disuntik (gagal hanya dicatat; baris tetap `SUPERSEDED`, P2).
  - Rute bayar: body `{ method }` divalidasi zod (`isPaymentMethod`); booking dimuat lewat token, metode harus ada di `availableMethods(...)` (limits dimuat admin dari `payment_method_limits`, settings dari `merchant_settings`), `holdUntil = paymentHoldUntil(...)`. Jawaban 200 `{ ok: true, payment: PaymentView }`.
  - `POST /api/bookings`: setelah booking PENDING, `method = initialMethod(...)`. Ada metode → `startBookingPayment`; sukses mengembalikan bentuk lama plus `payment`, dengan `payment_url` diisi qrString bila QRIS. Gagal: bila `available.length === 1` batalkan booking seperti sekarang (dengan filter `.eq("status","PENDING")`, F10) dan kembalikan galatnya; bila lebih dari satu, booking tetap PENDING dan jawaban 201 tanpa `payment` (pelanggan memilih di `/pesanan`). Tanpa metode (tanpa default, lebih dari satu metode): 201 tanpa charge.
- [ ] **Step 1:** tes gagal lewat fake client dan adapter palsu: reuse `PENDING` tanpa panggilan gateway; `CREATING` → `createCharge` sekali lalu `complete`; `complete` false → `cancelCharge` dan BK113; kanal belum aktif → `mark_method_unavailable`, BK109, tidak ada `recordChargeRejection`; galat jaringan → `fail_booking_payment`, 502; 55P03 → 503 `BUSY`; metode yang tidak tersedia di rute → BK109 tanpa RPC; body tanpa metode → 400; token salah → 404. `POST /api/bookings`: merchant `{qris}` tetap mengembalikan `payment_url` (perilaku lama); merchant dua metode tanpa default → 201 tanpa charge; gagal dengan dua metode → booking tidak dibatalkan.
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS, `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 5: Commit** "Bayar booking dengan metode pilihan pelanggan".

### Task 8: Webhook lewat `booking_payments`

**Files:**
- Modify: `src/app/api/webhooks/[provider]/route.ts`, `route.test.ts`, `src/lib/payments/webhook-status.ts` (+tes)

**Interfaces:**
- Consumes: Task 2 (`settle_booking_payment`), Task 6 (`verifyXenditPayment` kind `payment_request`).
- Perilaku: referensi dari body (`extractProviderOrderId`; Xendit juga `data.reference_id` untuk permintaan bayar dan `external_id` untuk invoice) → cari `booking_payments` (`reference`, `provider`); tidak ada → cari `bookings.payment_reference` dan pakai jalur lama (verifikasi QR lalu UPDATE bersyarat `status = 'PENDING'`, seperti sekarang) untuk notifikasi dari kode yang dibuat aplikasi lama selama jendela deploy (spec keputusan 3). Tanda tangan, cek sandbox, `mapProviderStatus` seperti sekarang. Verifikasi: Midtrans per `reference`; Xendit per jenis dari `method` baris (`qris` → qr id dari `gateway_txn` atau body, `va_*|shopeepay|dana|ovo` → `payment_request` dengan `gateway_txn`, `card|alfamart|indomaret` → `invoice` dengan `gateway_txn`). Cocokkan status PAID, `reference`, dan nominal dengan `booking_payments.amount`. Lalu `settle_booking_payment`: `PAID` → `onPaid` dan `recordPaidEvent`; `ALREADY` → `onPaid` dan `recordPaidEvent` (kesempatan kedua, seperti sekarang); `DUPLICATE`/`LATE` → `console.warn` tanpa notifikasi dan tanpa funnel; BK102 → 200 dan log; 55P03 → 503; galat lain → 500. Booking berstatus apa pun tetap diverifikasi bila barisnya belum `PAID`/`DUPLICATE` (F1).
- [ ] **Step 1:** tes gagal: settle dipanggil dengan id baris dan nominal terverifikasi; baris `SUPERSEDED` tetap diverifikasi dan dilunasi; booking `CANCELLED` → verifikasi berjalan, hasil `LATE`, tanpa `onPaid`; baris tidak ada tetapi `bookings.payment_reference` cocok → jalur lama; Xendit VA memakai `gateway_txn` ke endpoint permintaan bayar; nominal beda → 200 tanpa settle; 55P03 → 503; tes yang ada untuk signature, sandbox, BK106, BK107 tetap lulus (diadaptasi ke fake client baru).
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS.
- [ ] **Step 5: Commit** "Lunasi booking lewat baris kode bayar".

### Task 9: Pengaturan metode di `/dashboard/payments`

**Files:**
- Create: `src/app/dashboard/payments/payment-methods-card.tsx`, `src/lib/validations/payment-methods.ts` (+tes)
- Modify: `src/app/dashboard/payments/page.tsx`, `src/app/dashboard/payments/actions.ts`, `src/lib/guide/content.ts` (panduan halaman Pembayaran)

**Interfaces:**
- Produces: `paymentMethodsSchema` (zod: `methods` array metode katalog unik minimal 1, `defaultMethod` metode atau null dan harus ada di `methods`; galat BK114 "Pilih paling sedikit satu metode, dan metode utama harus salah satu yang aktif."), aksi `savePaymentMethods(input: { methods: string[]; defaultMethod: string | null }): Promise<ActionResult>` dengan klien sesi (`createClient`), menulis `payment_methods`, `default_payment_method`, dan menghapus metode yang dinyalakan ulang dari `unavailable_methods`.
- UI sesuai papan `Pengaturan`: kelompok metode, saklar per metode, metode yang tidak didukung gateway aktif nonaktif dengan alasan ("Tidak tersedia di Xendit"), metode di `unavailable_methods` dengan pesan "Belum aktif di akun gateway Anda. Aktifkan di dashboard gateway lalu nyalakan lagi.", batas nominal dari `payment_method_limits` (dimuat server dengan admin client, hanya kolom batas), pilihan "Tanpa metode utama" atau satu metode aktif, pratinjau, tombol simpan nonaktif bila tidak ada metode aktif. Tanpa koneksi ACTIVE: kartu menampilkan ajakan menghubungkan gateway.
- [ ] **Step 1:** tes skema gagal (kosong, duplikat, default di luar daftar, metode asing). **Step 2:** FAIL. **Step 3:** implementasi skema, aksi, kartu, panduan. **Step 4:** PASS; `content.test.ts` lulus.
- [ ] **Step 5: Commit** "Atur metode bayar di Pembayaran".

### Task 10: Halaman bayar pelanggan dan tanda pengembalian dana

**Files:**
- Create: `src/app/pesanan/[token]/payment-panel.tsx` (klien), `src/app/pesanan/[token]/payment-display.tsx`, `src/lib/payments/payment-view.ts` (+tes, murni: memuat dan memetakan baris aktif)
- Modify: `src/app/pesanan/[token]/page.tsx`, `booking-status-view.tsx`, `pay-now-button.tsx` (dihapus bila diganti panel), `src/app/dashboard/bookings/booking-state.ts` (+tes), `booking-detail-panel.tsx`, `src/lib/booking/dashboard.ts` atau `src/app/dashboard/_today/action-list.tsx` (Perlu tindakan), `src/app/dashboard/bookings/actions.ts` (F2), `src/lib/guide/content.ts` bila teks halaman berubah

**Interfaces:**
- Consumes: Task 7 (`PaymentView`, rute bayar), Task 1 (`availableMethods`, `initialMethod`, `METHOD_INFO`).
- Produces: `activePayment(rows): PaymentView | null` (baris `PENDING` terbaru yang belum kedaluwarsa). Halaman memuat `booking_payments` milik booking (admin client, filter `booking_id` dan `merchant_id`), metode tersedia, dan metode awal.
- UI sesuai papan `Main` (layar pilih, bayar QRIS, VA, dompet, halaman gateway, lunas, kedaluwarsa): metode utama terpilih dengan tombol "Pilih metode lain"; tanpa metode utama daftar berkelompok; VA dengan tombol salin; dompet dengan tombol buka aplikasi dan QR di layar lebar; OVO dengan teks "Cek notifikasi di aplikasi OVO"; halaman gateway dengan tombol yang membuka `display.url`. Pesan galat dari rute ditampilkan apa adanya. Polling status yang ada tetap. Selama masa tenggang (`expires_at` lewat, booking `PENDING`, ada baris `PENDING` atau `SUPERSEDED`): "Menunggu konfirmasi pembayaran". Merchant `{qris}` melihat layar QRIS yang sama seperti sekarang (tanpa daftar metode).
- Dashboard: `late_paid_at` → lencana dan kartu "Dibayar setelah dibatalkan, kembalikan dana" (booking CANCELLED) atau "Dibayar dua kali, kembalikan satu pembayaran" (booking PAID) di panel booking, dan masuk Perlu tindakan sebagai "Kembalikan dana".
- F2: `cancelBooking` pada booking `PENDING` dengan baris `PENDING|SUPERSEDED`: `cancelCharge` tiap baris (admin client difilter merchant) sebelum membatalkan; hasil `UNSUPPORTED` atau gagal → aksi tetap berhasil dengan `warning: "Kode bayar pelanggan masih bisa dipakai sampai kedaluwarsa. Bila pelanggan terlanjur membayar, booking ditandai Kembalikan dana."`, ditampilkan sebagai toast.
- [ ] **Step 1:** tes gagal `payment-view.test.ts` (memilih baris aktif, mengabaikan kedaluwarsa dan `SUPERSEDED`), `booking-state.test.ts` (tindakan "Kembalikan dana" untuk `late_paid_at`), tes aksi cancel bila ada seam.
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS; tangkap layar halaman lewat dev server terhadap Postgres harness tidak diwajibkan, tetapi `npm run build` harus lulus.
- [ ] **Step 5: Commit** "Pelanggan memilih metode bayar di halaman pesanan".

### Task 11: Pesanan meja: tautan gateway tidak melewati pesanan (F3, F4 sisi TS)

**Files:**
- Modify: `src/lib/orders/checkout.ts`, `src/app/dashboard/pesanan-meja/actions.ts`, `src/app/api/meja/status/[token]/route.ts`, tes terkait

**Interfaces:**
- Consumes: Task 4 (BK111 dan BK096 di `start_order_payment`), Task 5 dan 6 (`cancelCharge` untuk `card` sebagai jenis halaman gateway: Snap atau invoice).
- Produces: `expireOrderCheckouts(admin, merchantId: string, orderId: string): Promise<void>`: sebelum RPC kasir, batal, atau ganti cara bayar, muat baris `order_payments` `PENDING` sumber `GATEWAY`; setelah RPC sukses panggil `cancelCharge` tiap baris (best effort, gagal dicatat). `startOrderCheckout`: `expiresInSeconds` tanpa `Math.max(60, ...)`; BK111 dipetakan 409.
- [ ] **Step 1:** tes gagal: `expiresInSeconds` 90 diteruskan apa adanya; `expireOrderCheckouts` memanggil `cancelCharge` untuk baris PENDING saja; kegagalan gateway tidak menggagalkan aksi kasir.
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS.
- [ ] **Step 5: Commit** "Batalkan tautan bayar pesanan meja yang sudah tidak berlaku".

### Task 12: Suite uji konkurensi S1 sampai S20

**Files:**
- Create: `supabase/tests/concurrency/seed.sql`, `scripts/concurrency/run.mts`, `scripts/concurrency/scenarios.mts`
- Modify: `package.json` (devDependencies `pg`, `@types/pg`; skrip `"test:concurrency": "tsx scripts/concurrency/run.mts"`)

**Interfaces:**
- Consumes: semua RPC Task 2 sampai 4.
- Perilaku sesuai bagian "Concurrency test plan" di audit: `DATABASE_URL` default `postgres://postgres:postgres@localhost:55432/postgres`; seed memakai id merchant sendiri; setiap skenario membuka N klien dari `pg.Pool({ max: N })`, dilepas bersama lewat barrier, tiap klien `begin; set local role ...; <SQL>; commit`. Cetak `PASS <id>` atau `FAIL <id>: <detail>`; exit 1 bila ada FAIL. Asersi global: tanpa `40P01`, `55P03` hanya di S18, setiap panggilan di bawah 5 detik. S19: `start_booking_payment` metode lain paralel dengan `settle_booking_payment(lama)`. S20: 10 kali ganti metode paralel. S9 memakai `settle_booking_payment` alih-alih UPDATE langsung. S14, S16, S17 wajib PASS (bukan expected FAIL).
- [ ] **Step 1:** tulis seed dan skenario.
- [ ] **Step 2:** `npm run docker:test` di latar sampai "Selesai", lalu `npm run test:concurrency` → semua PASS. Perbaiki SQL di migration task terkait HANYA dengan migration baru `20261204000500_*` bila ada skenario gagal (migration yang sudah di-commit tidak diedit).
- [ ] **Step 3:** `npm run docker:down`.
- [ ] **Step 4: Commit** "Uji checkout dengan banyak koneksi paralel".

### Task 13: Dokumen dan pemeriksaan akhir

**Files:**
- Modify: `docs/DECISIONS.md` (#48: tabel kode bayar, masa tenggang 5 menit untuk semua booking PENDING, peluncuran senyap, `unavailable_methods`, kunci idempoten, `lock_timeout`), `AGENTS.md` bagian Status (satu paragraf: metode bayar, migration `20261204000100` sampai `0400` wajib diterapkan ke produksi SEBELUM deploy, `npm run test:concurrency`), `docs/FSD.md` bila memuat aturan pembayaran booking, spek (status "disetujui", catat penyimpangan: masa tenggang untuk semua PENDING).

- [ ] **Step 1:** tulis dokumen.
- [ ] **Step 2:** `npm run check` lulus (lint tanpa error baru).
- [ ] **Step 3: Commit** "Catat keputusan metode bayar".
