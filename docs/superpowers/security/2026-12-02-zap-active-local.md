# OWASP ZAP aktif lokal, 2026-12-02

Pemindaian aktif (Task 8 rencana `2026-12-01-perbaikan-keamanan.md`) terhadap app yang berjalan lokal di atas stack Supabase self-host. Produksi tidak disentuh sama sekali.

## Penyiapan

- Stack: Docker Compose self-hosting resmi Supabase (folder `docker/` repo `supabase/supabase`), proyek compose `markysec`, gateway Envoy di port host 55380. Hanya `db`, `auth`, `rest`, `storage`, `meta`, dan gateway yang dinyalakan; studio, realtime, functions, imgproxy, supavisor, dan analytics tidak. Supabase CLI tidak dipakai.
- Rahasia baru dibuat untuk sesi ini (JWT secret acak, `ANON_KEY` dan `SERVICE_ROLE_KEY` HS256 ditandatangani ulang, password Postgres acak). Tidak ada nilai produksi yang dipakai.
- Ke-88 migration di `supabase/migrations/` diterapkan berurutan dengan `psql` sebagai `postgres` di dalam container db, tanpa error. `public.bookings`, `public.merchants`, dan `analytics_overview` terverifikasi ada.
- Data uji: satu merchant STUDIO `zaptest` (dibuat lewat GoTrue admin API, sudah onboarding), layanan `FULL` dan `ON_SITE`, jam buka 7 hari, satu staf, voucher publik `HEMAT10`, tiga booking (`CONFIRMED`, `PAID`, `PENDING`) dengan token yang diketahui, satu area dan meja dengan `qr_token`, satu item menu, pesan dari meja aktif. Tanpa koneksi payment gateway.
- App: salinan repo tanpa `.env.local` (Next memuat `.env.local` otomatis, isinya kunci produksi), `npm run build` lalu `next start -p 3100` dengan env lokal saja (URL Supabase lokal, kunci lokal, `TOKEN_ENCRYPTION_KEY`, `IP_HASH_SALT`, `CRON_SECRET` baru). Midtrans, Xendit, Resend, WhatsApp, Sentry, VAPID kosong; `ALLOW_SANDBOX_PAYMENTS` tidak diset.
- ZAP: image `zaproxy/zap-stable`, target `http://host.docker.internal:3100`.
- Selama pemindaian, tabel batas laju (`booking_attempts`, `event_attempts`, `order_attempts`, `username_check_attempts`, `voucher_attempts`) dikosongkan tiap 3 detik supaya aturan aktif tidak hanya melihat 429. Sebagian permintaan tetap kena 429 saat burst.

## Pemindaian yang dijalankan

| Pemindaian | Perintah | Hasil |
| --- | --- | --- |
| Publik penuh | `zap-full-scan.py -m 5 -j` (spider, AJAX spider, aktif) dengan hook yang mendaftarkan `/`, `/untuk/*`, `/masuk`, `/daftar`, `/lupa-password`, `/syarat`, `/privasi`, `/zaptest`, `/pesanan/<token>` (+ `invoice`, `ubah-jadwal`, `pengingat`), `/meja/<qr>` | 103 URL, FAIL 0, WARN 5, PASS 138 |
| API publik | `zap-api-scan.py -f openapi` dengan OpenAPI 3 buatan sendiri: `POST /api/bookings`, `/api/vouchers/check`, `/api/events`, `/api/meja/{qr}/pesan`, `/api/meja/status/{token}`, `/api/webhooks/{provider}`, `/api/pesanan/{token}/bayar`, `batal`, `ubah-jadwal`, `pengingat`; `GET /api/username-check`, `/api/slots`, `/api/slots/nearest`, `/api/tables`. Contoh body diambil dari skema zod | 74 URL, FAIL 0, WARN 3, PASS 119 |
| Dashboard bersesi | `zap-full-scan.py -m 5` ke `/dashboard`, cookie `sb-localhost-auth-token` (format `@supabase/ssr` 0.12, `base64-`) disuntik lewat aturan replacer, `/auth/signout` dikecualikan dari proxy, spider, dan pemindaian aktif; hook mendaftarkan 25 halaman dashboard termasuk `?b=`, invoice, ekspor, CSV analitik | 178 URL, FAIL 0, WARN 5, PASS 138 |

Catatan pemindaian dashboard: ZAP mati tiga kali tepat saat aturan `DomXssScanRule` (40026) dimulai (log berhenti, API ZAP menolak koneksi, juga dengan `--shm-size=2g`). Run keempat menonaktifkan 40026 lewat hook dan selesai. Sesi tetap valid sepanjang run (halaman `/dashboard/settings` dan `/dashboard/availability` muncul sebagai bukti form di laporan). `JWT_EXPIRY` stack lokal dinaikkan ke 6 jam supaya proxy tidak me-refresh token di tengah pemindaian.

## Tabel alert (Sedang ke atas, plus Rendah yang relevan)

| Aturan | Risiko (keyakinan) | URL contoh | Penilaian |
| --- | --- | --- | --- |
| 100000 Server Error | Rendah (API) | `POST /api/meja/{qr}/pesan` 500 | **Nyata**, lihat R1. |
| 10202 Absence of Anti-CSRF Tokens | Sedang (Rendah) | form `/masuk`, `/daftar`, `/lupa-password`, `/reset-password`, `/dashboard/settings`, `/dashboard/availability` | Positif palsu. Form adalah Server Actions; Next membandingkan `Origin` dengan host. Diverifikasi: POST aksi `/masuk` dengan `Origin: http://evil.example` ditolak, log server `x-forwarded-host ... does not match origin ... Aborting the action`. |
| 20012 Anti-CSRF Tokens Check | Sedang (Sedang) | sama dengan 10202 | Positif palsu, alasan sama. |
| 10055 CSP: Wildcard Directive | Sedang (Tinggi) | semua halaman HTML | Diterima. Yang dianggap lebar hanya `img-src https:` dan `media-src https:`; `script-src` sudah ber-nonce dengan `strict-dynamic`. Gambar merchant dan avatar Google datang dari host luar. Opsional: persempit ke host Supabase Storage dan `lh*.googleusercontent.com`. |
| 10055 CSP: style-src unsafe-inline | Sedang (Tinggi) | semua halaman HTML | Diterima. Tema publik memakai `style` inline dari `themeToCssVars()`; tanpa skrip inline, dampaknya terbatas pada injeksi CSS. |
| 10106 HTTP Only Site | Sedang (Sedang) | `/pesanan/` | Positif palsu untuk lokal. Produksi HTTPS dengan HSTS preload (laporan baseline 2026-12-01). |
| 90004 COEP, COOP, CORP tidak ada | Rendah (Sedang) | semua halaman dan API | Diterima. COEP memblokir pixel dan media pihak ketiga. Opsional dan murah: `Cross-Origin-Opener-Policy: same-origin` (login Google memakai redirect, bukan popup). |
| 100001 Unexpected Content-Type | Rendah | 404 untuk path API acak | Positif palsu: halaman 404 Next berupa HTML. |
| TRACE ke `/` dan `/api/*` | Info (log app) | `TRACE /` 500 `Internal Server Error` | Diterima. Next tidak mendukung TRACE; respons tidak memantulkan apa pun. |
| Webhook order id tak dikenal | Info (log app) | `POST /api/webhooks/midtrans` 200 | Diterima, lihat R4. |
| 10031 User Controllable HTML Attribute | Info | `next` di `/masuk`, `tab` di `/dashboard/pesanan-meja` | Positif palsu; React meng-escape nilai atribut. |
| 10058 GET for POST | Info | aksi di `/masuk`, `/dashboard/availability` | Positif palsu; Server Action hanya dijalankan lewat POST. |

Tidak ada alert Tinggi. Aturan injeksi SQL (termasuk timing PostgreSQL), XSS pantul dan tersimpan, path traversal, SSTI, injeksi perintah, open redirect, dan SSRF tidak memunculkan alert di ketiga pemindaian.

## Temuan nyata dan usulan perbaikan

**R1 (Rendah). Byte NUL di string JSON menjadi 500 dan kode SQLSTATE mentah bocor.** Postgres menolak `\u0000` di kolom `text` (22P05). Zod meloloskannya, jadi RPC gagal:

- `POST /api/meja/{qr}/pesan` dengan `customerName: "Ta\u0000mu"` membalas 500 `{"error":"22P05","message":"Terjadi gangguan..."}`. `reply()` di `src/app/api/meja/[qr]/pesan/route.ts:46-49` mengembalikan `code` apa adanya; untuk kode tak dikenal itu SQLSTATE Postgres (`route.ts:82-87`). Ini melanggar aturan AGENTS bahwa kode `error` harus stabil.
- `POST /api/bookings` dengan `customer_name` atau `customerNote` berisi `\u0000` membalas 500 generik (`src/app/api/bookings/route.ts:220`), tidak bocor tapi semestinya 400.
- `POST /api/events` dengan atribusi berisi `\u0000` membalas 204, insert gagal diam-diam dan tercatat di log (`src/app/api/events/route.ts:93-95`).

Usulan: satu refine bersama di skema zod string publik (`src/lib/validations/booking.ts`, `table-order.ts`, `funnel.ts`, `reminder-prefs.ts`) yang menolak `\u0000` sehingga jalurnya 400 dengan pesan Indonesia, dan `reply()` di route meja memetakan kode yang tidak diawali `BK` ke kode stabil generik, bukan SQLSTATE. Tambah tes positif dan negatif sesuai aturan error, catat di `docs/ERROR-CODES.md`.

**R2 (Rendah). `/dashboard/pesanan-meja/cetak?meja=<bukan uuid>` melempar error.** `meja` dari query langsung masuk `.eq("id", meja)` (`src/app/dashboard/pesanan-meja/cetak/page.tsx:19-22`); Postgres menolak (22P02) dan halaman jatuh ke error boundary (hanya digest, tanpa detail). Hanya pemilik akun yang bisa memicunya, tidak ada kebocoran data, tapi pemindaian menghasilkan 539 error di log. Usulan: validasi uuid dan abaikan atau `notFound()` bila tidak valid.

**R3 (Info). `DomXssScanRule` tidak bisa dijalankan di dashboard.** Bukan cacat app, tapi celah cakupan; lihat bagian berikut.

**R4 (Diterima). Webhook tanpa tanda tangan dengan order id tak dikenal dibalas 200 dan dicatat.** `src/app/api/webhooks/[provider]/route.ts:124-130` sengaja membalas 200 agar gateway tidak retry selamanya; verifikasi tanda tangan memang butuh kunci merchant pemilik booking. Akibatnya siapa pun bisa membanjiri log dengan `orderId` buatan sendiri (903 baris dari pemindaian API). Opsional: potong `orderId` di log ke panjang wajar dan pertimbangkan batas laju per IP untuk webhook.

## Yang tidak dicakup

- `DomXssScanRule` (40026) di dashboard (ZAP mati, lihat di atas). Di halaman publik aturan ini berjalan tanpa alert.
- Isi Server Actions dashboard tidak di-fuzz bermakna: ZAP tidak bisa menyusun payload Flight Next, jadi aksi simpan layanan, voucher, tema, denah, dan hapus akun hanya tersentuh sebagai POST form generik. Hak akses aksi ini tetap bergantung pada tinjauan kode dan RLS.
- Tidak ada uji antar-tenant (merchant kedua mencoba data merchant pertama); itu wilayah uji RLS di `99_verify.sql`.
- PostgREST, GoTrue, dan Storage tidak dipindai langsung; hanya lewat app.
- Alur bayar sungguhan (Midtrans Snap, Xendit Invoice), `/api/payments/[provider]/connect` dan `callback`, cron (`/api/cron/*`), `/api/staff/clip`, `/api/pesanan/[token]/push`, `/api/bookings/[id]/status`, dan contoh webhook Xendit (spesifikasi hanya memberi contoh body Midtrans).
- Routing domain sendiri di `src/proxy.ts` (host selain app hanya teruji sebagai `host.docker.internal`, yang diperlakukan sebagai host app).
- Perilaku platform Vercel (TRACE, header edge) dan produksi; produksi hanya dipindai pasif di laporan baseline 2026-12-01.

Laporan mentah ZAP (HTML dan JSON, cookie sesi disamarkan) disimpan di luar repo, di direktori scratchpad sesi ini.
