# Keputusan teknis & penyimpangan dari PRD

Catatan tiap tempat di mana implementasi berbeda dari
`docs/PRD-Smart-Booking-Invoicing-SaaS-V3.md`, beserta alasannya.

## 1. Anon tidak boleh INSERT langsung ke `bookings`

**PRD bagian 4:** `INSERT public (anon)` pada tabel `bookings`.

**Implementasi:** `anon` tidak mendapat hak apa pun ke tabel `bookings`.
Pembuatan booking berjalan lewat `POST /api/bookings` dengan service role.

**Alasan:** PRD bagian 5 sendiri mensyaratkan pembuatan booking berada dalam
satu transaksi bersama pengecekan bentrok dan pemanggilan API payment gateway.
Kalau `anon` bisa menulis langsung, siapa pun bisa melewati jalur itu —
menyisipkan booking berstatus `PAID` tanpa membayar, memalsukan
`service_price`, atau membanjiri kalender merchant. Logika transaksionalnya
tetap sama persis seperti di PRD, hanya pintu masuknya yang ditutup.

## 2. Pengecekan slot bentrok lewat fungsi, bukan SELECT publik

**PRD bagian 4:** `SELECT ... public (hanya cek bentrok)` pada `bookings`.

**Implementasi:** fungsi `public.get_booked_ranges(username, from, to)` yang
`SECURITY DEFINER` dan hanya mengembalikan `start_datetime` dan
`end_datetime`.

**Alasan:** RLS bekerja per baris, bukan per kolom. Memberi `anon` hak SELECT
untuk "cek bentrok" berarti memberinya seluruh isi baris — termasuk
`customer_name` dan `customer_whatsapp` pelanggan lain. Fungsi ini memenuhi
kebutuhan yang sama tanpa membocorkan data pribadi.

## 3. Token payment gateway dipisah ke schema `private`

**PRD bagian 4:** kolom `merchants.payment_access_token`.

**Implementasi:** dua tabel —
`public.payment_connections` (metadata: provider, account id, status, masa
berlaku) dan `private.payment_credentials` (access & refresh token,
terenkripsi).

**Alasan:** dua hal. Pertama, OAuth Connect butuh lebih dari satu kolom
(refresh token, expiry, scope, provider account id) dan merchant bisa
menghubungkan Midtrans maupun Xendit. Kedua, kolom di tabel `public` selalu
terjangkau PostgREST; satu policy yang salah tulis langsung membocorkan token.
Schema `private` tidak diekspos ke API sama sekali, jadi hanya kode server yang
bisa menyentuhnya.

`payment_connections` juga punya `connection_mode` (`OAUTH` / `MANUAL_KEY`,
membedakan token hasil OAuth Connect dari Server Key yang di-paste manual) dan
`environment` (`SANDBOX` / `PRODUCTION`, per-merchant, per-koneksi). Kolom
`environment` tidak punya rujukan di PRD sama sekali — ini konsep produk baru
dari fase kredensial-manual. Sumber kebenarannya adalah kolom ini di DB, bukan
`MIDTRANS_ENV`/`XENDIT_ENV` di `src/lib/env/server.ts`: kedua env var itu
hanya konfigurasi proses-level (mis. base URL API mana yang dipanggil server
saat belum ada satu pun merchant terhubung), sedangkan `environment` per baris
menentukan kredensial dan endpoint mana yang dipakai untuk merchant tertentu.
Kalau keduanya berbeda, kolom `environment` merchant yang menang.

## 4. Exclusion constraint di samping pessimistic locking

**PRD bagian 5A:** `SELECT ... FOR UPDATE` untuk mencegah double-booking.

**Implementasi:** keduanya. Constraint `bookings_no_overlap` (GiST exclusion
atas `merchant_id` + `tstzrange`, difilter status `PENDING`/`PAID`) menjadi
jaminan utama; `FOR UPDATE` tetap dipakai di Phase 5 untuk menghasilkan pesan
error yang ramah sebelum API payment gateway dipanggil.

**Alasan:** `FOR UPDATE` hanya melindungi baris yang sudah ada — dua request
yang sama-sama menyisipkan baris baru tidak saling mengunci. Constraint-nya
yang membuat slot bentrok mustahil tersimpan, apa pun jalur masuknya.

## 5. Halaman publik dibaca dengan klien anon tanpa sesi

`createPublicClient()` di `src/lib/supabase/server.ts` sengaja tidak membawa
cookie. Halaman `/[username]` selalu dibaca sebagai peran `anon`, termasuk
ketika pengunjungnya merchant yang sedang login.

**Alasan:** dengan begitu policy `anon` dan `authenticated` bisa dipisah tegas.
Kalau keduanya digabung, `authenticated` butuh hak SELECT tabel penuh untuk
membaca profil merchant lain, dan hak itu otomatis mencakup kolom
`whatsapp_number` milik semua merchant.

## 6. Kolom snapshot pada `bookings`

`bookings` menyimpan `service_name`, `service_price`, dan `duration_minutes`
sendiri, dengan `service_id` yang `ON DELETE SET NULL`.

**Alasan:** merchant akan mengubah harga dan menghapus layanan. Tanpa snapshot,
riwayat booking lama ikut berubah nilainya atau kehilangan nama layanan —
masalah nyata begitu ledger dipakai untuk rekap pemasukan.

## 7. `merchants.username` nullable

Baris `merchants` dibuat otomatis oleh trigger `handle_new_user` saat signup,
padahal username baru ditentukan di halaman onboarding. Selama masih `NULL`,
proxy memaksa user ke `/onboarding`, dan merchant tersebut tidak muncul di
policy publik mana pun.

## 8. Tabel `reserved_usernames`

Username merchant menempati segmen URL teratas (`/[username]`), satu ruang nama
dengan `/dashboard`, `/login`, `/api`, dan seterusnya. Tabel ini plus trigger
`reject_reserved_username` mencegah merchant mengklaim kata yang akan
menaungi route aplikasi.

## 9. Batas paket ditegakkan di database

Trigger `enforce_service_limit` menolak layanan kedua untuk paket `STARTER`,
dan `subscription_tier` tidak masuk daftar kolom yang boleh di-UPDATE oleh
peran `authenticated`.

**Alasan:** batas paket adalah aturan bisnis yang menentukan pendapatan. Kalau
hanya dicek di UI, siapa pun yang memanggil PostgREST langsung dengan anon key
bisa melewatinya — termasuk menaikkan tier-nya sendiri.

## 10. Auth tetap Supabase, bukan Clerk

Sempat dipertimbangkan memakai Clerk. Tidak jadi, karena seluruh model
keamanan sudah terikat ke `auth.uid()`: 17 RLS policy, foreign key
`merchants.id → auth.users(id)`, dan trigger `handle_new_user`.

Memakai Clerk berarti memilih antara memasangnya sebagai third-party auth
provider Supabase — dua sistem identitas untuk satu produk — atau membuang RLS
dan memindahkan seluruh kontrol akses ke kode aplikasi. Yang kedua membuang
properti keamanan terkuat dari desain ini.

Ekonominya juga tidak cocok: paket Pro Rp79.000/bulan, sementara Clerk menagih
biaya tetap bulanan plus per-MAU — termasuk untuk merchant Starter yang gratis
dan mungkin tidak pernah konversi.

Yang benar-benar hilang dengan tidak memakai Clerk adalah Organizations, yang
baru relevan saat fitur multi-staff paket Studio dibangun. Sampai saat itu tiba,
tabel `staff` biasa sudah cukup.

## 11. Password sebagai jalur masuk utama

Awalnya hanya Magic Link dan Google. Ditambahkan email + password, dengan
Magic Link dipertahankan sebagai opsi "masuk tanpa password".

Alasannya audiens: pemilik usaha kecil membuka Marky dari HP. Magic Link
memaksa mereka keluar aplikasi, mencari email yang sering mendarat di tab
Promosi, lalu kembali. Setiap perpindahan itu kehilangan sebagian orang.

Pesan kegagalan sengaja tidak membedakan "email tidak terdaftar" dari "password
salah", dan `resetPasswordForEmail` selalu melaporkan berhasil — supaya halaman
masuk tidak bisa dipakai memetakan siapa saja yang punya akun.

## 12. Kuota transaksi ditegakkan di database

Batas 10 transaksi/bulan paket STARTER semula hanya ditampilkan di dashboard
dan tidak ditegakkan di mana pun — merchant Starter bisa memakai Marky tanpa
batas selamanya.

Sekarang dijaga trigger `bookings_enforce_quota`. Yang dihitung adalah booking
`PENDING` + `PAID` yang dibuat bulan berjalan menurut waktu Jakarta; booking
`CANCELLED` mengembalikan kuotanya, supaya pesanan yang ditinggalkan pelanggan
tidak menghanguskan jatah merchant.

Angka di dashboard memanggil `my_quota_usage()`, yang memakai fungsi hitung
yang sama dengan trigger — supaya yang ditampilkan tidak pernah berbeda dari
yang diberlakukan.

Sisa celah yang diketahui: dua insert bersamaan bisa sama-sama lolos dan
melewati kuota satu baris. Advisory lock per merchant di dalam transaksi
`POST /api/bookings` akan menutupnya di Phase 5.

## 13. Grant EXECUTE fungsi harus dicabut eksplisit dari anon & authenticated

Migration awal sudah benar menangani tabel: setiap tabel di-`REVOKE ALL` dulu
dari `anon`/`authenticated`, karena Supabase memasang `ALTER DEFAULT
PRIVILEGES` yang memberi `ALL` pada tabel baru di schema `public`.

Yang terlewat: Supabase memasang default privileges yang sama untuk **fungsi**.
`REVOKE EXECUTE ... FROM PUBLIC` yang ditulis di migration awal tidak menyentuh
grant langsung ke `anon`/`authenticated` tersebut, sehingga setiap fungsi ikut
terekspos di `/rest/v1/rpc/`.

Yang paling serius: `count_bookings_this_month(uuid)` bisa dipanggil tanpa sesi
sama sekali, membocorkan jumlah transaksi bulan berjalan milik merchant mana
pun yang UUID-nya diketahui.

Diperbaiki di `20260730000300_lock_down_function_execute.sql`, yang juga
memasang `alter default privileges in schema public revoke execute on functions
from anon, authenticated` supaya kelas bug ini tidak terulang — fungsi baru
sekarang tertutup secara default, dan yang memang publik wajib di-`GRANT`
eksplisit.

Ditemukan lewat Supabase security advisor setelah migration diterapkan ke
project cloud, lalu dikonfirmasi langsung dengan membaca `pg_proc.proacl` dan
`pg_default_acl`. Regresinya sekarang dijaga tes di `supabase/tests/99_verify.sql`.

## 14. Tipe `my_quota_usage` ditulis manual, berbeda dari hasil generate

`supabase gen types` menuliskan `quota` sebagai `number` non-null, padahal
`booking_quota_for_tier()` mengembalikan `NULL` untuk paket PRO dan STUDIO.
Generator tidak bisa menyimpulkan nullability dari nilai balik fungsi SQL.

`src/types/database.ts` memakai `quota: number | null`. Kalau file itu suatu
saat diganti hasil generate, perbedaan ini harus dipasang kembali.

## 15. Next.js 16, bukan 14/15

PRD menyebut Next.js 14/15. `create-next-app@latest` memasang 16.2.12. App
Router tetap sama; perbedaan yang berdampak: konvensi `middleware.ts` berganti
nama menjadi `proxy.ts` dengan named export `proxy` (lihat `src/proxy.ts`).

## 16. RPC `get_payment_credential`/`upsert_payment_credential` untuk menembus schema `private`

Task 4 (halaman Pembayaran) awalnya diinstruksikan tanpa migration baru,
dengan asumsi `createAdminClient()` (klien service_role via PostgREST) bisa
langsung membaca/menulis `private.payment_credentials` karena "melewati
RLS". Itu keliru: RLS dan **exposed schema** PostgREST adalah dua lapis
proteksi yang berbeda. Service role memang melewati RLS, tapi PostgREST
menolak permintaan ke schema yang tidak ada di daftar "Exposed schemas"
untuk **peran apa pun** — termasuk service_role — karena penyaringannya
terjadi di level routing PostgREST, sebelum peran diperiksa sama sekali.
`docs/SETUP.md` bagian 4 secara eksplisit melarang `private` masuk daftar
itu, jadi tanpa jalan lain, `payment_credentials` sama sekali tidak bisa
disentuh dari kode aplikasi manapun.

Solusinya sama dengan pola yang sudah dipakai `get_booked_ranges` untuk
menyembunyikan tabel `bookings` dari `anon`: dua fungsi `SECURITY DEFINER` di
schema `public` (yang exposed) —`get_payment_credential` dan
`upsert_payment_credential` — yang mengakses `private.payment_credentials`
dengan hak pemilik fungsi, bukan hak pemanggil. Hanya `service_role` yang
diberi `GRANT EXECUTE`; `anon`/`authenticated`/`PUBLIC` eksplisit direvoke.
Keduanya menerima `merchant_id` + `provider` (bukan `connection_id` mentah)
dan memverifikasi kepemilikan baris `payment_connections` sendiri lewat
constraint unique `payment_connections_unique_provider`, supaya pemanggil
tidak bisa membaca/menimpa kredensial connection_id milik merchant lain
sekalipun connection_id itu tertebak.

Ditambahkan di `20260730000600_payment_credential_rpc.sql`, diuji lewat
`npm run docker:test` (hak EXECUTE per peran + round-trip upsert/get) di
`supabase/tests/99_verify.sql` bagian 10.

## 17. Format tanggal/jam selalu Asia/Jakarta, tidak pernah zona waktu host

`src/lib/format.ts` (`formatDateTime`, `formatDate`, `formatTime`) sengaja
menghitung sendiri jam dinding WIB (geser instant UTC-nya +7 jam, baca lewat
getter UTC) alih-alih memakai zona waktu proses yang merendernya. Sebelum
perbaikan ini fungsi-fungsi itu memakai `date-fns/format` polos, yang selalu
resolve ke `TZ` proses Node — tidak ada satu pun dari `Dockerfile`,
`compose.yaml`, atau `next.config.ts` yang menyetel `TZ`, jadi server produksi
(mis. Vercel) berjalan UTC dan setiap jam yang ditampilkan meleset 7 jam dari
label "WIB" di sampingnya, termasuk jam kedaluwarsa QRIS dan bukti pembayaran
di `/pesanan/[token]`.

Asia/Jakarta dipilih sebagai satu-satunya zona tampilan (bukan opsional per
pengguna) karena Marky hanya melayani merchant Indonesia dan WIB adalah
UTC+7 tetap tanpa DST — aman dihitung manual tanpa data zona waktu IANA.

## 18. `access_token` booking ada di path URL, bukan header/cookie

`/pesanan/[token]` mengidentifikasi booking lewat token 192-bit di path URL
(`ROUTES.bookingStatus`), bukan lewat header Authorization atau cookie sesi.
Ini keputusan sadar — pelanggan tidak login, jadi tautan itu sendiri HARUS
jadi satu-satunya bukti akses, dan token di path (bukan query string) tidak
ikut ke server via header seperti cookie akan.

Konsekuensinya: token ini otomatis tersimpan di riwayat browser pelanggan dan
di access log platform (Vercel dsb, mana pun yang mencatat path request).
Entropinya (192 bit) membuat tebakan brute-force tidak praktis, jadi ini
diterima sebagai trade-off desain, BUKAN diabaikan begitu saja — dicatat di
sini supaya tidak ada yang nanti menambah logging path request (mis. APM,
analytics) tanpa sadar itu berarti mencatat token akses booking pelanggan.

## 19. Tidak ada load balancer terpisah di depan aplikasi

PRD tidak menyebutkan load balancer secara eksplisit, tapi topik ini muncul
saat mengoptimalkan performa dashboard — wajar untuk ditanyakan kenapa tidak
ada nginx/HAProxy di depan Next.js.

**Implementasi:** tidak ada. Produksi berjalan langsung di Vercel tanpa
reverse proxy tambahan.

**Alasan:** di Vercel, distribusi request sudah inheren pada platform itu
sendiri — Anycast edge network yang merutekan tiap request ke titik terdekat,
lalu Fluid Compute yang me-reuse instance function yang sudah hangat dan
menskalakannya otomatis sesuai beban. Menaruh nginx/HAProxy di depannya
menambah satu hop jaringan tanpa manfaat: tidak ada beberapa server asal yang
perlu diseimbangkan bebannya, karena Vercel sendiri sudah menjadi lapisan itu.

`app-prod` di `compose.yaml` (port 3001, profil `prod`) bisa terlihat seperti
cikal-bakal topologi produksi self-hosted, tapi bukan — itu alat verifikasi
lokal untuk memastikan image produksi berhasil dibangun dan berjalan sebelum
deploy, dijalankan satu instance, tanpa proxy di depannya, dan tidak pernah
dipakai melayani traffic sungguhan.

Trade-off yang sadar diambil: keputusan ini terikat pada Vercel sebagai
platform hosting. Kalau self-hosting (mis. VM sendiri atau Kubernetes) suatu
saat menjadi jalur produksi, premis "distribusi request sudah inheren" tidak
lagi berlaku, dan reverse proxy plus beberapa replika aplikasi harus
dipertimbangkan ulang dari awal — bukan diasumsikan sudah beres karena
pernah tidak dibutuhkan di Vercel.

## 20. `regions: ["sin1"]` di `vercel.json`, dan keterikatannya ke region Supabase

**Status: pemindahan sudah dijalankan (2026-08-20).** Database dan Vercel
Functions kini sama-sama di Singapura. Runbook lengkap beserta catatan
pelaksanaannya ada di `docs/SUPABASE-REGION-MOVE.md`.

**Implementasi:** `vercel.json` menetapkan `"regions": ["sin1"]` (Singapura)
untuk seluruh Vercel Functions — termasuk Route Handler, Server Action, dan
cron `/api/cron/cancel-unpaid`. Project Supabase yang dipakai adalah
`booka-sg` (`fsloouakiaagdrcchzfc`) di `ap-southeast-1`.

**Alasan:** tanpa `regions` disetel, Vercel Functions default ke `iad1`
(Washington, D.C.). Karena hampir setiap route dashboard melakukan query ke
Supabase, tiap request akan menyeberangi Pasifik dua kali sebelum
responsnya terkirim.

Yang menentukan pilihan region BUKAN kedekatan ke pengguna, melainkan
kedekatan ke database. Vercel menuntaskan TLS di edge PoP terdekat dengan
pengguna lalu meneruskan ke region function lewat backbone-nya, jadi hop
pengguna→function praktis dibayar sekali per request. Hop
function→database dibayar pada SETIAP round-trip berurutan, dan satu
navigasi dashboard masih melakukan sekitar tiga. Round-trip database
berlipat; hop pengguna tidak. Karena pengguna Marky juga ada di Asia
Tenggara, Singapura kebetulan memenangkan keduanya sekaligus.

**Catatan sejarah — asumsi region pernah salah dan tidak ketahuan.** Revisi
pertama entri ini menyatakan project Supabase ada di `ap-southeast-1` dan
membangun seluruh alasannya di atas itu. Kenyataannya project lama
(`ydhllxeeymvthgfsqmkb`) berjalan di `ap-northeast-1` (Tokyo), dan itu baru
ketahuan saat hendak deploy. Selama beberapa commit, `main` berisi
kombinasi function-Singapura + database-Tokyo yang lebih lambat daripada
sebelum optimasi — tanpa satu pun error yang menandainya. Pelajarannya:
verifikasi region lewat `npx supabase projects list`, jangan diingat-ingat.

Trade-off yang tetap ada: ini pin satu region, bukan multi-region. Pengguna
jauh dari Asia Tenggara akan mendapat latensi lebih tinggi dibanding kalau
function-nya tersebar. Untuk profil pengguna Marky (merchant Indonesia,
lihat keputusan #17 soal zona tampilan WIB) trade-off ini menguntungkan.

**Kaitan yang wajib diingat:** region Supabase dan `regions` di
`vercel.json` harus selalu bergerak bersama. Kalau project Supabase
dipindahkan lagi, `regions` di sini wajib ikut berubah — kalau tidak,
performa mundur diam-diam tanpa error apa pun.

## 21. Paket Starter mendapat sebagian kustomisasi tampilan

PRD bagian 1 menempatkan "Custom Theme" sepenuhnya di paket Pro. Implementasi
memberi paket Starter tiga preset gratis (Bersih, Hangat, Malam), pilihan gaya
sudut, foto profil, dan FAQ.

Alasannya: halaman merchant Starter justru halaman yang memasang watermark
"Dibuat dengan Marky". Halaman itu etalase platform, dan etalase yang seragam
dan hambar merugikan kami sendiri. Batas yang terasa — tiga preset premium,
warna sendiri, background foto, pilihan font, ukuran teks, dan video layanan
masih terkunci — mendorong upgrade lebih baik daripada tembok penuh yang
membuat merchant tidak pernah tahu ada yang bisa dibeli.

FAQ sengaja terbuka untuk semua paket: manfaatnya adalah berkurangnya
pertanyaan berulang yang masuk ke WhatsApp merchant, dan itu manfaat yang
membuat merchant bertahan cukup lama untuk akhirnya upgrade.

Penegakannya berlapis dua, dan lapisannya tidak saling menggantikan. Trigger
`merchant_themes_enforce_tier` menolak nilai premium saat ditulis. Fungsi
`resolveTheme()` di `src/lib/theme/resolve.ts` memangkasnya lagi saat dibaca,
karena trigger TIDAK pernah menyala saat merchant Pro **turun** ke Starter —
barisnya sudah terlanjur premium dan tidak ada UPDATE yang terjadi.

## 22. Terang/gelap diturunkan, bukan dipilih

Tema halaman publik tidak punya kolom `color_mode`. Kalau merchant bisa
menyetel mode gelap terpisah dari warna, ia bisa memasang kelas `dark` di atas
preset berlatar putih dan halamannya jadi tidak terbaca. `resolveTheme()`
menurunkannya dari luminansi permukaan yang sudah jadi, sehingga keduanya
mustahil tidak sinkron.

Alasan yang sama membuat `font_pair` dan `corner_style` nullable dengan null
berarti "ikut preset". Sebagai kolom `not null` bernilai default, memilih preset
Elegan tidak akan pernah memakai sudut tajam dan font Playfair miliknya — nilai
default kolom selalu menang atas nilai preset.

## 23. Warna aksen dipecah jadi isian dan teks

`accent` menghasilkan dua token berbeda: `--accent-fill` memakai warna mentah
pilihan merchant untuk latar tombol, sedangkan `--accent-text` sudah digeser ke
arah hitam atau putih sampai kontrasnya terhadap latar mencapai 4.5:1.

Dengan begitu merchant tetap mendapat kuning cerah yang dia inginkan untuk
tombol, tanpa pernah bisa menghasilkan tulisan yang hilang. Menolak warnanya
mentah-mentah akan terasa seperti aplikasi yang rewel; membiarkannya apa adanya
menghasilkan halaman booking yang tidak terbaca.

## 24. Path berkas dibatasi ke folder merchant di level database

`service_media.path`, `service_media.poster_path`, dan
`merchant_themes.background_image_path` datang dari browser. Ketiganya
sekarang terikat constraint `check` yang mewajibkan path diawali
`{merchant_id}/` dengan charset `[A-Za-z0-9._/-]` dan tanpa `..`.

Charsetnya sempit karena `background_image_path` berakhir di dalam
`url("...")` pada CSS halaman publik. Tanpa pembatasan, nilai seperti

    x.webp"), url("https://pihak-ketiga/beacon.png

menghasilkan daftar `background-image` yang SAH menurut CSS — halaman yang
berjalan di domain kita memuat URL pihak ketiga dan membocorkan IP pengunjung.
Tanda kutip, kurung, koma, dan spasi mustahil masuk, jadi tidak ada lagi cara
keluar dari `url()`.

Ditegakkan di database, bukan hanya di Zod: policy Storage sudah membatasi ke
folder siapa merchant boleh MENULIS berkas, tapi tidak membatasi path apa yang
boleh DIRUJUK sebuah baris. Aturan yang sama diulang di
`src/lib/media/path.ts` semata untuk memberi pesan yang bisa dibaca sebelum
requestnya sampai ke Postgres.

`merchants.avatar_url` menyimpan URL penuh dan bisa berisi tautan Google dari
proses signup, jadi tidak bisa diberi constraint yang sama. Server Action
`updateProfileMedia` yang membatasinya: hanya URL dari bucket kita sendiri yang
diterima saat DITULIS. Nilai lama dari Google tetap berfungsi karena tidak
pernah divalidasi ulang saat dibaca.

## 25. FAQ disimpan lewat satu fungsi, bukan delete lalu insert

Penyimpanan FAQ mengganti seluruh daftar. Sebagai dua panggilan terpisah dari
Server Action, insert yang ditolak — oleh constraint panjang atau trigger batas
sepuluh — meninggalkan penghapusan yang sudah commit, dan merchant kehilangan
seluruh FAQ-nya justru pada saat menekan Simpan.

`public.replace_merchant_faqs(jsonb)` membungkus keduanya. Satu pemanggilan
fungsi adalah satu statement, jadi delete dan insert berhasil bersama atau
gagal bersama. Fungsinya `security invoker` supaya RLS tetap berlaku;
`authenticated` bisa memanggil `auth.uid()` dari dalamnya karena Supabase
memberi `usage` pada schema `auth` ke peran itu — sudah diverifikasi lewat
`supabase db dump --schema auth` pada project ini. Tiruannya sekarang ada di
`supabase/tests/00_supabase_stub.sql`; tanpa tiruan itu, uji yang mengharapkan
penolakan lulus karena alasan yang salah.

## 26. Berkas Storage dibersihkan saat layanan dihapus

`ON DELETE CASCADE` menghapus baris `service_media`, tapi tidak tahu apa-apa
soal berkas di bucket. `deleteService` mengumpulkan path media sebelum
penghapusan dan mengembalikannya, lalu kliennya menghapus berkasnya. Tanpa ini
setiap layanan yang dihapus meninggalkan gambar dan video yang dibayar
selamanya tanpa pernah dirujuk apa pun.

## 27. Notifikasi lewat `after()` + `notification_log`, bukan message queue

**PRD bagian 3 & 5B:** WhatsApp lewat Baileys di VPS, dan webhook melempar
event ke message queue (Upstash QStash) supaya respons 200 tetap cepat.

**Implementasi:** webhook menjadwalkan `notifyBookingPaid()` dengan `after()`
dari `next/server` — dikerjakan setelah respons 200 terkirim, dalam fungsi
yang sama. Pengiriman WhatsApp lewat gateway self-host (WAHA/Evolution, turunan
Baileys, sesuai PRD) yang dipanggil HTTP, dengan adapter yang juga mendukung
Fonnte. Email lewat REST API Resend tanpa SDK.

**Alasan:** belum ada pemasukan, jadi tidak ada komponen berbayar. `after()`
memenuhi alasan PRD meminta queue (respons cepat) tanpa infrastruktur baru.
Yang hilang dibanding queue adalah retry otomatis bila fungsi mati sebelum
`after()` selesai. Celah itu ditambal dua cara: event webhook duplikat untuk
booking yang sudah PAID memicu ulang notifikasi, dan tabel `notification_log`
dengan unique `(booking_id, kind, channel)` memastikan pesan yang sudah
terkirim tidak pernah terkirim lagi, siapa pun pemanggilnya.

Reminder H-1 menumpang cron harian (batas paket Hobby), dijadwalkan 08:00 WIB
supaya pesan tidak datang dini hari. Kalau volume naik, ganti `after()` dengan
queue sungguhan di satu titik: `defaultDeps.onPaid` di route webhook.

## 28. Multi-staf: kalender per staf, jam staf di tabel sendiri

**PRD bagian 1:** paket Studio "Multi-staff", tanpa rincian.

**Implementasi:** tabel `staff` dan `staff_availability` (satu rentang per
hari; staf tanpa baris mengikuti jam kerja usaha), `bookings.staff_id` +
snapshot `staff_name`, dan `bookings_no_overlap` diubah menjadi per
(merchant, staf). Pelanggan memilih staf atau "Siapa saja"; untuk yang kedua
`create_booking` menugaskan staf aktif pertama yang jamnya cocok dan masih
kosong, di dalam advisory lock yang sama.

**Alasan beberapa pilihan:**

- Jam staf tidak ditaruh sebagai kolom `staff_id` di `availability`, karena
  banyak tempat membaca tabel itu sebagai "jam kerja usaha" (slot publik,
  onboarding, peringatan setup) dan baris staf akan diam-diam mengubah arti
  semuanya.
- `bookings.staff_id` memakai `NO ACTION`, bukan `SET NULL`: memindahkan
  booking ke kalender tanpa staf bisa menabrak booking lain di sana. Staf
  yang punya riwayat dinonaktifkan, bukan dihapus.
- Turun paket tidak menghapus staf. `create_booking`, `/api/slots`, dan
  halaman publik sama-sama mengabaikan staf bila paketnya bukan Studio, jadi
  kalender kembali satu dan semuanya pulih saat upgrade lagi.
- Aturan slot di `computeStaffSlots` (TypeScript) adalah cermin aturan di
  `create_booking` (SQL). Keduanya diuji terpisah: `staff-slots.test.ts` dan
  bagian 30 `99_verify.sql`. Kalau salah satu berubah, ubah keduanya.

## 29. Domain sendiri: verifikasi TXT per merchant, routing di proxy

**PRD bagian 1:** paket Studio "Custom Domain".

**Implementasi:** satu domain per merchant di `merchant_domains`. Merchant
memasang CNAME/A ke Vercel **dan** TXT `_marky.<domain>` berisi token acak
miliknya (`_booka.<domain>` masih diterima untuk pengaturan lama); server memeriksa keduanya (Vercel REST API + `dns.resolveTxt`)
sebelum service role menandai `ACTIVE`. `src/proxy.ts` me-resolve host asing
lewat RPC `resolve_custom_domain` (di-cache 60 detik per instance) dan
me-rewrite `/` ke `/{username}`; selain halaman publik merchant itu, semua
path dialihkan ke domain Marky.

**Alasan:**

- TXT per merchant wajib. Cukup memeriksa "DNS sudah mengarah ke Vercel"
  membuka celah penyerobotan: merchant A mendaftarkan domain B lebih dulu,
  lalu menekan Periksa begitu B memasang CNAME. Token membuktikan siapa yang
  menguasai DNS.
- Unik hanya untuk `ACTIVE` (partial unique index). Klaim `PENDING` ganda
  tidak saling memblokir, jadi penyerobot tidak bisa "mengunci" nama domain
  orang lain hanya dengan mendaftarkannya.
- Host yang tidak dikenal jatuh ke aplikasi biasa, bukan 404. Kalau
  `NEXT_PUBLIC_APP_URL` salah isi, semua host terlihat asing; 404 berarti
  seluruh situs mati tanpa pesan error yang jelas.
- Turun paket mematikan domain lewat `resolve_custom_domain` (yang mensyaratkan
  STUDIO) tanpa menghapus barisnya, sama seperti staf (#28).

## 30. Storybook 10, bukan 9

Spek F0 menyebut Storybook 9. Yang terpasang Storybook 10 dengan
`@storybook/nextjs-vite`, karena itu versi yang mendukung Next 16 dan Vite 8.

## 31. Batas booking manual dan jadwal ulang oleh merchant

Merchant maksimal membuat 50 booking `MANUAL` per 24 jam bergulir (BK035, semua status termasuk `CANCELLED`) dan menjadwal ulang satu booking maksimal 3 kali (BK036, `merchant_reschedule_count`), supaya akun merchant tidak bisa dipakai membanjiri notifikasi ke nomor pelanggan; angkanya mungkin perlu diskalakan per paket nanti.

## 32. Target sentuh 44px hanya untuk layar sentuh

Sidebar desktop memakai baris shadcn `h-8` karena dipakai dengan pointer; target 44px berlaku di layar sentuh (`max-md`, navigasi bawah dan panel booking). Tidak ada baris 44px di sidebar desktop.

## 33. Keputusan F4: pengingat, push, dan lisensi web-push

Pengingat hanya punya dua offset, H-1 dan pagi hari jadwal, karena cron Vercel Hobby jalan sekali sehari pukul 08.00 WIB. Tampilan ke pelanggan memangkas offset ke yang masih terjangkau (`reachableOffsets`): H-1 hanya bila 08.00 WIB hari sebelumnya belum lewat, hari H hanya bila 08.00 WIB hari itu belum lewat dan booking mulai paling cepat 08.30. Booking yang sudah selesai tidak menampilkan pengingat. Cron memproses maksimal 1000 booking per offset per jalan dan mencatat peringatan bila batas tercapai. Payload web push membawa path saja, bukan URL absolut, karena `sw.js` hanya membuka origin sendiri. Pembatalan booking `REQUESTED` oleh pelanggan tidak menampilkan baris kebijakan selain "Belum ada pembayaran." (Keputusan 4 rencana F4). Pustaka `web-push` berlisensi MPL-2.0 (copyleft per berkas): dipakai apa adanya sebagai dependensi npm tanpa memodifikasi sumbernya, sehingga tidak ada kewajiban membuka kode Marky.

## 34. Promosi: banner dan voucher

Voucher dan banner hanya untuk Pro dan Studio. Trigger `enforce_promo_tier` menjaga tulis, pembaca menjaga tampilan: merchant yang turun ke Starter tetap menyimpan barisnya, tetapi banner tidak tampil, `public_vouchers` kosong, dan kode apa pun ditolak sebagai tidak ditemukan (`BK050`). Polanya sama dengan tema berbayar dan `resolveTheme()`.

Tidak ada tabel `voucher_redemptions`. Booking adalah buku besarnya (`voucher_id`, salinan `voucher_code`, `discount_amount`), dan pemakaian dihitung di dalam `create_booking` setelah advisory lock per merchant, sehingga dua pelanggan yang berebut kuota terakhir terserialisasi. Karena hitungannya turunan, booking yang dibatalkan atau kedaluwarsa otomatis membebaskan pemakaian tanpa trigger pelepas; `PAID` dan `CONFIRMED` tetap dihitung selamanya.

Rumus diskon: persen dibulatkan setengah ke atas dan dibatasi `max_discount`, nominal apa adanya, keduanya dibatasi harga. Bila harga awal minimal Rp1.500 dan harga akhir jatuh di Rp1 sampai Rp1.499, diskon dikurangi sampai harga akhir tepat Rp1.500 (minimum QRIS). Harga akhir Rp0 boleh dan menjadi `CONFIRMED`. DP dan semua aturan F2 memakai harga setelah diskon.

Kode rahasia hanya bisa dipakai dengan kode persis, lewat `POST /api/vouchers/check` (10 percobaan per hash IP dan merchant per 15 menit, gagal tertutup dengan 503) atau `create_booking`. Route cek tidak menerima nomor WhatsApp supaya tidak bisa dipakai menebak apakah suatu nomor pernah jadi pelanggan.

Batas 3 banner tayang bersamaan ditegakkan trigger `enforce_banner_live_limit` di database, bukan hanya di form. Draf dan banner yang sudah berakhir tidak dihitung, jadi banner terjadwal berikutnya tetap bisa disimpan.

Banner di halaman publik tidak berputar otomatis: baris gulir horizontal dengan `scroll-snap`, banner berikutnya mengintip. Tanpa timer, tanpa tombol jeda, tanpa urusan reduced motion.

Anon hanya punya hak kolom tertentu di `merchant_banners` (tanpa `published` dan timestamp). Query publik karena itu tidak boleh memakai kolom di luar daftar itu, termasuk di `order()`: urutan pemecah seri memakai `id`, bukan `created_at`.

## 35. Tampilan lanjutan: merek, susunan, latar bergerak

Bagian halaman yang bisa disusun hanya `PROMO`, `SERVICES`, dan `FAQ`, karena hanya itu yang benar-benar ada di halaman publik. Kepala profil selalu paling atas, watermark selalu paling bawah, dan `SERVICES` tidak bisa disembunyikan. Database menyimpan urutan sebagai permutasi persis tiga kunci (constraint tanpa fungsi), sedangkan pembaca `visibleSections()` tetap menormalkan, supaya fase berikutnya yang menambah bagian cukup memperbarui constraint. Urutan dirender di dalam `BookingFlow` pada langkah 1, karena tombol banner memegang state alur.

Logo dan susunan untuk semua paket; foto sampul, gaya tombol selain `FILLED`, dan latar `MOTION` untuk Pro dan Studio. Trigger `enforce_theme_tier` hanya menolak perubahan ke nilai premium, bukan nilai lama: merchant yang turun paket tetap bisa menyimpan bagian lain tanpa menghapus sampulnya, dan `resolveTheme()` memangkasnya saat baca.

Berkas tema lama (logo, sampul, background) dihapus server setelah upsert berhasil, bukan sebelumnya, supaya halaman publik tidak pernah menunjuk berkas yang hilang. Unggahan yang belum pernah tersimpan dan diganti lagi langsung dihapus dari browser.

Latar bergerak adalah satu lapisan `fixed` di belakang seluruh halaman; semua teks dan kontrol duduk di permukaan solid, jadi kontras tetap dihitung terhadap kartu. Di layar lebar, pola selain gelombang ditaruh di kolom 440 px yang sama dengan isi halaman. Bentuk memakai mesin `seek(t)` murni (loop 12 detik, hanya `translate`/`rotate`/`scale`; morf `border-radius` dari kanvas dibuang karena bukan properti kompositor). Gelombang, Aurora, dan Partikel animasi CSS `transform`/`opacity`.

Gerakan berhenti saat `prefers-reduced-motion`, hemat data, dan tab tersembunyi; tombol jeda 44 px selalu tersedia selama gerakan bisa berjalan, dan Bentuk melanjutkan dari posisi jeda. Lapisan dimuat malas lewat `next/dynamic` hanya untuk tema `MOTION` (sekitar 4,4 KB gzip), warna dasar dirender server sehingga tidak ada pergeseran tata letak.

Warna teks tombol `FILLED` ikut dijaga minimal 4,5:1 dengan `ensureContrast`, karena pemilih hitam/putih bawaan tidak menjamin rasio itu pada aksen bernada tengah (preset Hangat).

## 36. Profil staf: foto dan klip

Profil staf (peran, perkenalan, keahlian, foto, klip) tinggal di kolom `staff`, bukan tabel baru, karena satu staf punya tepat satu profil. Hanya Studio yang punya staf, jadi seluruh fitur ikut paket itu.

Klip mentah (GIF atau video) tidak pernah disajikan ke pelanggan. Browser mengunggahnya ke bucket privat `staff-clip-uploads`, lalu `/api/staff/clip` mengubahnya dengan `ffmpeg-static` menjadi MP4 bisu maksimal 5 detik plus poster JPG di `merchant-media`, dan menghapus berkas mentah apa pun hasilnya. GIF besar dan berat; MP4 jauh lebih kecil dan bisa ditahan saat reduced motion. `motion_path` hanya bisa ditulis `service_role`, supaya klien tidak bisa menunjuk berkas yang tidak pernah diproses.

Unggahan mentah dibatasi policy storage: hanya merchant Studio, hanya ke folder staf miliknya sendiri, dengan nama dan ekstensi yang sama dengan yang diterima route. Route memeriksa sesi dan `Content-Length` sebelum membaca badan, menjalankan ffmpeg tanpa shell dengan whitelist protokol (`file`) dan format, batas waktu 45 detik, dan encoder dibatasi 2 utas. Diterima sadar: berkas mentah yang diunggah tetapi tidak pernah dikirim ke route akan tertinggal di bucket privat (tidak terbaca siapa pun); bila menumpuk, tambahkan pembersih terjadwal.

Klip diputar sekali tanpa suara dengan tombol "Putar lagi", bukan loop, sehingga tidak ada gerakan lebih dari 5 detik yang butuh tombol jeda. Saat reduced motion atau hemat data, hanya poster yang tampil dan MP4 tidak diminta sama sekali. Jam kosong terdekat tiap staf datang dari `/api/slots/nearest` (satu panggilan `get_booked_ranges` untuk 14 hari).

Isi langkah 2 dan 3 alur booking kini selalu berada di kartu solid, karena latar bergerak F6 ada di belakang seluruh halaman.

## 37. Restoran: kapasitas kursi dan meja

`merchant_settings.table_mode` punya tiga nilai: `NONE` (bawaan, satu booking per slot seperti layanan biasa), `AREA` (total kursi per jam, tanpa denah), dan `TABLE` (per meja, pelanggan memilih meja atau "Pilihkan untuk saya"). Merchant yang tidak menyalakannya tidak berubah sama sekali: `bookings_no_overlap` hanya berlaku untuk booking `capacity_mode = 'NONE'`, dan semua baris lama bernilai itu.

Layanan reservasi ditandai lewat `seat_duration_minutes` (lama duduk) plus rentang `party_min`/`party_max`. Kursi dan meja dihitung di dalam `create_booking`, `create_manual_booking`, dan `move_booking_slot`, di bawah advisory lock merchant yang sama dan setelah membersihkan booking kedaluwarsa, sehingga dua pelanggan yang berebut kursi atau meja terakhir terserialisasi. Meja juga dijaga eksklusi per meja di database sebagai jaring kedua. Semua parameter baru `create_booking` punya default null, jadi kode aplikasi lama tetap jalan selama jeda antara migration dan deploy.

Denah hanya ditulis lewat `save_dining_layout` (atomik, di bawah kunci merchant). Urutannya upsert dulu, baru hapus, supaya meja yang dipindah ke area baru tidak ikut terhapus kaskade bersama area lamanya. Penghapusan meja atau area yang masih punya reservasi mendatang ditolak (`BK062`). Meja yang bertumpuk di satu area ditolak di validasi form. `anon` membaca ketersediaan hanya lewat `get_seat_availability` dan `get_table_status`, yang mengembalikan jam, jumlah, dan status saja, tanpa data pelanggan lain.

Reservasi gratis mengikuti artboard ResData: tanpa pemilih voucher dan tanpa ringkasan harga Rp 0. Penanda ruangan (Jendela, Pintu, Kasir) dan slot "Penuh" dicoret tidak dibangun. Baris "Lebih dari N? Lihat Paket acara" dibangun umum sebagai "Lihat layanan lain" yang kembali ke daftar layanan, karena tidak setiap restoran punya layanan paket acara.

Diterima sadar: pemilih jam saat jadwal ulang menghitung kursi atau meja milik booking itu sendiri, sehingga jam yang sebenarnya muat (misalnya menggeser 30 menit) bisa tidak tampil. `move_booking_slot` sendiri menghitung dengan benar; perbaikannya parameter pengecualian booking di `get_seat_availability` bila keluhan muncul.

## 38. Panduan merchant baru

Checklist "Panduan memulai" (6 langkah) dihitung dari data sungguhan lewat satu panggilan `onboarding_state()`, bukan dari centang manual: layanan ada, jam buka ada, cara menerima uang siap (gateway terhubung ATAU semua layanan aktif bayar di tempat atau ajukan dulu, supaya merchant tanpa gateway tidak disuruh menghubungkannya), tampilan pernah disimpan, tautan pernah dibagikan, dan booking pertama masuk. Aturannya ada di modul murni `src/lib/guide/guide.ts` supaya bisa diuji tanpa database.

Progres yang bukan data (tur sudah dilihat, checklist disembunyikan, tautan sudah disalin) disimpan di `merchant_onboarding_progress`, satu baris per merchant, hanya bisa dibaca pemiliknya dan hanya ditulis lewat `save_onboarding_progress`. Klien tidak punya hak INSERT/UPDATE langsung.

Tur coachmark memakai `Dialog` Radix dengan target `data-tour`: fokus terkunci di kartu, Enter maju, Esc menutup, gulir halaman dikembalikan. Tur Hari ini mulai sendiri sekali untuk merchant baru, lima langkah di desktop dan empat di HP (kartu di atas nav bawah). Langkah yang targetnya tidak ada (misalnya fitur paket Pro atau Studio untuk merchant Starter) dilewati, jadi Starter hanya melihat langkah ringkasan di halaman itu.

Semua teks panduan ada di satu modul `src/lib/guide/content.ts` dan ditulis dari perilaku halaman yang sebenarnya, bukan dari rencana; `content.test.ts` memeriksa bahwa setiap target tur benar-benar terpasang di kode. Halaman yang berubah wajib memperbarui teksnya. Slot video tiap halaman sengaja kosong ("Video panduan belum tersedia.") sampai videonya dibuat; tidak ada durasi atau angka karangan.

## 39. Landing page Marky dan SEO

Halaman pemasaran pindah ke route group `(marketing)` dengan layout sendiri, sehingga font dan token Coral landing tidak menyentuh dashboard, halaman booking, atau halaman legal. `/` dan enam `/untuk/<slug>` dirender statis saat build; satu-satunya permintaan dinamis adalah cek username.

General Sans di-host sendiri (`src/assets/fonts/general-sans/`, ITF Free Font License yang mengizinkan pemakaian komersial dan self-host; berkas lisensi ikut di-commit). Font memakai `display: "optional"`, bukan `swap`: H1 tidak digambar ulang saat font tiba, jadi kunjungan pertama di jaringan lambat bisa memakai font cadangan, dan kunjungan berikutnya memakai General Sans dari cache.

Cek ketersediaan username dibuka untuk publik karena setiap username merchant memang sudah publik lewat `/<username>` dan sitemap. Yang dijaga adalah beban database: RPC `check_username_claim` (hanya `service_role`) mencatat percobaan per hash IP dan menolak setelah 30 cek per 10 menit. IP diambil dari `x-forwarded-for`, yang di Vercel ditulis ulang oleh platform sehingga tidak bisa dipalsukan pengunjung; IP kosong (hanya terjadi di luar Vercel) dibiarkan lewat seperti rate limit booking. Formulir hanya menampilkan status dari server untuk slug yang sedang tertulis.

Kontak (WhatsApp, Instagram, Threads, X, TikTok) dan email penyelenggara datang dari konfigurasi; ikon yang nilainya masih penanda tidak dirender, jadi tidak ada tautan mati. Perbandingan paket satu sumber di `src/lib/plans.ts`. Tombol paket jujur: pendaftaran selalu mulai di Starter.

Klaim di landing disesuaikan dengan produk, bukan sebaliknya: pengingat H-1 plus pagi hari jadwal (opsional) hanya untuk Pro dan Studio, pindah jadwal oleh pelanggan hanya bila merchant mengizinkan, dan perubahan paket dibantu tim Marky (tidak ada "ganti paket kapan saja"). Pemilih contoh (usaha, pesan, paket) memakai radio bawaan plus CSS `:has()` tanpa JS, dan semua panel ada di HTML supaya terbaca mesin pencari.

HeroMotion berulang (pengecualian atas arahan "satu gerakan saat dimuat") dengan tombol jeda, hanya `transform`/`opacity`, berhenti saat reduced motion, hemat data, dan tab tersembunyi; server merender frame diam slip Lunas.

Anggaran kinerja Lighthouse mobile tidak tercapai sepenuhnya: Performance 88 (target 90), LCP simulasi sekitar 3,8 detik (target 2,5 detik), padahal LCP teramati sekitar 50 ms dan desktop 100. Angka simulasi sama dengan baseline landing lama (89, 3,85 detik), karena bebannya JS seluruh aplikasi (terutama klien Sentry di root layout), bukan landing. Transfer skrip 315 KB, di bawah anggaran baseline plus 25 KB. Perbaikan berikutnya: muat klien Sentry hanya bila DSN diisi.

Pemeriksaan desain F10: review anti-slop (commit `57b92d4`) menemukan tiga FAIL yang sudah diperbaiki (tautan teks di kaki halaman dan kebijakan kini 44 px; deretan kartu kembar di "Kebijakan singkat" dan halaman `/untuk/*` diganti daftar bergaris). Hallmark sloplint (render) belum dijalankan karena menjalankan kode dari repo luar perlu izin pemilik proyek.

## 40. Masa awal gratis

Produk masih tahap awal, jadi semua merchant mendapat akses penuh gratis; pemilik berencana menagih per layanan nanti. Migration `20261123000100_free_early_access.sql` menjadikan `STUDIO` default `merchants.subscription_tier` dan menaikkan merchant yang sudah ada. Seluruh pengecekan tier (trigger, RPC, halaman) sengaja tidak disentuh dan terbuka otomatis karena tier = STUDIO. Untuk menagih lagi: ubah tier per merchant, kembalikan default kolom lewat migration baru, dan set `EARLY_ACCESS_FREE` di `src/lib/plans.ts` ke `false`. Konstanta itu hanya mengatur catatan "Semua fitur gratis selama masa awal." di landing, `/dashboard/billing`, dan `PromoUpsell`; tabel harga tetap tampil. `/syarat` diberi satu kalimat soal masa awal. Tidak ada alur pembayaran baru. Fixture `supabase/tests/99_verify.sql` bagian 1-70 memasang default sementara ke STARTER; bagian 71 memulihkan STUDIO dan mengujinya.


## 41. Batas atas QRIS

Midtrans menerima QRIS 1 sampai 10.000.000 per transaksi. Minimumnya sudah dijaga (`MIN_ONLINE_CHARGE`, BK022), maksimumnya belum, sehingga booking PENDING di atas Rp10.000.000 gagal ditagih lalu dibatalkan. Kini `MAX_ONLINE_CHARGE` di `payment-mode.ts` dipakai form layanan (FULL, DEPOSIT, dan REQUEST karena ditagih QRIS setelah disetujui; hitungannya lewat `computeAmounts`, tanpa voucher) dan trigger `bookings_enforce_max_online_charge` (BK037, 422, migration `20261124000200`) sebagai jaring terakhir untuk status PENDING saja. Layanan lama yang sudah melewati batas tetap bisa dipesan lewat ON_SITE; yang FULL/DEPOSIT ditolak saat booking, sampai merchant mengubahnya.

## 42. Funnel iklan dan link-in-bio

Spek: `docs/superpowers/specs/2026-11-18-ads-funnel-design.md`. Enam keputusan pengendali (boleh dikoreksi pemilik):

1. Tautan pendek `?t=slug` di domain Marky atau domain sendiri merchant, bukan layanan pemendek luar.
2. Atribusi sentuhan terakhir per sesi tab, tanpa cookie.
3. `PAID` dan `BOOKED` ditulis server, bukan browser.
4. Purchase dikirim dari halaman terima kasih tanpa token. Pelanggan yang menutup tab sebelum membukanya tidak memicu Purchase di browser; ini alasan pengiriman dari server ada di rencana berikutnya.
5. Paket tidak dikunci selama masa awal gratis (#40). Usulan saat penagihan dimulai: link-in-bio dan tautan iklan di semua paket, pixel dan funnel per kanal di Pro dan Studio.
6. Tanpa banner cookie: Marky sendiri tidak memakai cookie pelacak, dan pixel adalah pilihan merchant yang diungkap di `/privasi`. Pemilik perlu memastikan ini cukup untuk UU PDP sebelum ada merchant yang memasang pixel.

Putusan implementasi:

- Pixel tidak pernah dimuat di `/pesanan` atau dashboard, dan navigasi antara `/pesanan` dan halaman berpixel selalu muat dokumen penuh. Ini pertahanan kebocoran token: URL pesanan memuat token, dan navigasi sisi klien bisa meneruskannya ke pixel. Meta memakai `fbq.disablePushState`; GA4 memakai `page_view` manual.
- `BOOKED` dan `PAID` ditulis server saja, hanya untuk booking ONLINE yang punya sesi.
- `resolve_ad_link` boleh dipanggil `anon` tanpa rate limit SQL, karena hanya membuka apa yang memang diterbitkan iklannya.
- `/api/events` dibatasi 120 per menit per hash IP per merchant, dan gagal terbuka (kejadian tetap diterima bila pengecekan batas gagal).
- `get_public_contacts` menghormati `contact_hidden` dan mengambil WhatsApp dari `merchants.whatsapp_number`. Ini membuka nomor yang sebelumnya hanya terlihat pemegang token booking, jadi ikon WhatsApp opt-in: `merchant_themes.public_whatsapp` bawaan `false` (migration `20261125000600`), dan nomor hanya dikembalikan ke `anon` bila merchant mencentangnya di `/dashboard/tautan`. Merchant lama tidak terpengaruh sampai mereka memilih.
- Review akhir: `section_order` menerima tiga bagian (tanpa LINKS, aplikasi lama) atau empat bagian, supaya penyimpanan Tampilan tidak gagal di antara migration dan deploy; LINKS yang hilang berarti paling depan. `Referrer-Policy: no-referrer` dipasang lewat header untuk `/pesanan/*` dan `/<username>/terima-kasih`, bukan hanya meta tag.
- Booking lapangan (#43) memakai versi `create_booking` dari migration funnel sebagai titik awal.
- Panduan: kunci `links` dan `ads` ditambahkan ke constraint `tours_seen` (migration `20261125000500`). Langkah checklist "Pasang tautan di bio Instagram" tidak ditambahkan karena butuh pembacaan data baru di `onboarding_state()`.


## 43. Booking lapangan

Spek: `docs/superpowers/specs/2026-11-18-court-booking-design.md`. Papan desain `docs/design/booking-flow/Lap*.dc.html` (L1 sampai L6) mengikat untuk tata letak, teks, dan keadaan layar.

**Pendekatan.** Tiga pilihan: A (lapangan sebagai baris `staff`), B (tabel `courts` sendiri, harga per jam, lama main pilihan), B' (B di atas tabel `staff` dengan kolom `kind`). Pemilik memilih B. A ditolak karena tidak bisa memilih lama main, tidak punya harga jam ramai, dan staf terkunci di Studio. B' ditolak karena kelak pelatih dan lapangan perlu dua sumber daya dalam satu booking, dan kolom staf (klip, bio) tidak relevan. Biayanya satu fase penuh seukuran F8.

**Sembilan keputusan pembuat spek** (boleh dikoreksi pemilik): staf dan lapangan tidak digabung; restoran dan lapangan boleh satu merchant tetapi tidak satu layanan (CHECK `court_unit_minutes is null or seat_duration_minutes is null`, cabang lapangan dicek sebelum cabang kursi); `create_booking` lama di-drop lalu dibuat ulang tanpa overload ganda; `price` layanan sewa adalah harga per jam di semua tampilan merchant; aturan harga tidak melewati tengah malam; seluruh lama main harus muat di jam kerja; "Mana saja" memilih menurut `sort_order` lalu nama; tanpa "slot terdekat" untuk sewa; enum `OLAHRAGA` di migration terpisah.

**Kode error.** BK070 (lapangan tidak tersedia), BK071 (lama main tidak valid), BK072 (tidak ada lapangan kosong), dan BK073 (di bawah). BK070 sampai BK072 dicek tidak bentrok dengan kode yang sudah ada, jadi tidak digeser. Semua kode dan pemetaannya ada di `docs/ERROR-CODES.md`.

**Putusan implementasi:**

1. **Pelanggan tidak bisa memindahkan diri ke slot lebih mahal (BK073).** Spek berkata jadwal ulang tidak menghitung ulang harga, dan itu bisa dimanfaatkan: pesan jam sepi lalu pindah ke jam ramai dengan harga sepi. Maka `reschedule_booking` oleh pelanggan menolak bila `court_price` slot baru lebih tinggi dari `service_price` tersimpan; sama atau lebih murah boleh, harga tidak berubah. Biayanya: pelanggan tidak bisa naik ke jam ramai sendiri, harus menghubungi merchant. Catatan produk: BK073 membandingkan dengan harga saat ini, jadi bila merchant menaikkan harga setelah booking dibuat, pelanggan itu tidak bisa lagi memindahkan booking ke jam yang sama atau lebih murah menurut tarif baru, sampai merchant memindahkannya. Bila layanan dihapus, perhitungan gagal dan pesan tetap "lebih tinggi".
2. **Semua jalur jadwal ulang menegakkan grid unit dan muat dalam jendela jam usaha seperti `create_booking`.** Jam mulai di luar grid mengembalikan BK001 (bukan kode baru), sama dengan jam di luar jam kerja. Biayanya: pesan BK001 untuk jam di luar grid agak kurang spesifik.
3. **Jadwal ulang memakai harga tersimpan.** Jadwal ulang tidak menghitung ulang harga di jalur mana pun. Jalur merchant (`move_booking_slot` oleh merchant, `reschedule_booking_by_merchant`) mempertahankan harga karena itu tindakan sengaja merchant.
4. **Merchant bisa memindah booking ke lapangan tujuan** (parameter `p_court_id`, migration `20261126001300`, papan L3). Lapangan tujuan harus milik merchant dan terkait layanan; bila tidak, BK070. Null berarti perilaku lama (lapangan sendiri dipertahankan). Biayanya: satu parameter tambahan di dua fungsi.
5. **`save_court_service` atomik dengan `p_activate`.** Simpan layanan sewa (kolom sewa, `service_courts`, aturan jam ramai lewat `save_court_pricing`) tadinya tiga tulis terpisah yang bisa meninggalkan layanan sewa setengah jadi. Kini satu RPC (`20261126000800`), dan `p_activate` (`20261126000900`) mengaktifkan layanan di transaksi yang sama. Biayanya: layanan baru dihapus kembali bila langkah sewa gagal, dan jalur ubah masih menulis UPDATE dasar sebelum RPC (pesannya menyebut penyimpanan bisa sebagian).
6. **Foto lapangan di path bersarang** `{merchant_id}/court/{court_id}/{berkas}`. Constraint awal melarang `/`, sehingga semua unggahan ditolak; `20261126001200` mengikat folder ke lapangan barisnya sendiri dan menolak `..`. Biayanya: path lama (tidak pernah ada, karena tidak ada unggahan yang lolos) tidak perlu migrasi. Foto tanpa alt tidak tampil di publik.
7. **Dua tombol Simpan di Lapangan dan denah** ("Simpan denah" dan "Simpan profil") alih-alih satu "Simpan" di papan L6. Penulisnya berbeda (RPC `save_venue_layout`, tabel `courts`, Storage); satu tombol yang menggabungkan membuat kegagalan sebagian ambigu. Biayanya: penyimpangan kecil dari papan, dan merchant harus menyimpan keduanya.
8. **Tab Lapangan di nav bawah HP hanya untuk merchant sewa** (papan L4), dengan target tur `nav-courts-mobile`; sidebar desktop memakai `nav-courts`. Biayanya: nav berbeda per jenis merchant.
9. **`excludeBookingId` hanya dihormati bagi merchant pemilik yang login.** Parameter ini mengabaikan satu booking saat menghitung jadwal (untuk pindah jadwal); bila anon boleh memakainya, ia bisa memeriksa ketersediaan seolah booking orang lain tidak ada. Biayanya: tidak ada bagi pelanggan; jadwal ulang pelanggan memakai jalur token.
10. **Panduan.** Kunci `courts` ditambahkan ke constraint `tours_seen` (`20261126001400`, bagian 86 tes). Panduan form layanan sewa disisipkan sebagai butir di halaman Layanan karena form itu hidup di dialog layanan, bukan halaman sendiri; langkah checklist baru tidak ditambahkan karena butuh pembacaan data baru di `onboarding_state()`.

**Urutan migration:** `20261126000100` (enum), `000200` (skema), `000300` (baca dan simpan), `000350` (pengerasan), `000400` (mesin booking), `000500` (voucher total sewa), `000600` (aturan harga publik), `000700` (penjaga jadwal ulang), `000800` (`save_court_service`), `000900` (`p_activate`), `001000` (onboarding), `001200` (path foto), `001300` (pindah ke lapangan), `001400` (kunci panduan). Nomor `001100` tidak dipakai. Semuanya setelah migration funnel (`20261125*`) karena `create_booking` memakai versi funnel sebagai titik awal; parameter baru ber-default null, jadi kode lama tetap jalan di antara migration dan deploy.

**Tes DB:** bagian 78 sampai 85 di `supabase/tests/99_verify.sql` (bukan 75 sampai 77 seperti rencana, karena funnel memakai 75 sampai 77), plus bagian 86 untuk kunci panduan. Jadwal ulang non-sewa masih bisa melewati tengah malam lewat `slot_within_hours` (bug lama, belum diperbaiki); jalur sewa sudah ketat.

## 44. Pesan dari meja lewat QR, bayar, dan invoice

Spek: `docs/superpowers/specs/2026-11-30-pesan-meja-qr-dan-invoice-design.md`.

**Pendekatan.** Tabel sendiri (`menu_*`, `orders`, `order_items`, `order_payments`, `invoices`), bukan menumpang `bookings`. Meja memakai `dining_tables`; meja buatan fitur ini `bookable_online = false`.

**Putusan:**

1. **Satu jalur pelunasan,** `settle_order_payment`, dipakai webhook dan kasir. Uang untuk pesanan yang sudah lunas atau batal dicatat `DUPLICATE` dan ditandai "Perlu pengembalian dana".
2. **Hitungan pajak punya dua sumber** yang wajib identik: `order_tax` (SQL) dan `orderTotals()` (`src/lib/orders/totals.ts`).
3. **Bayar online memakai halaman milik gateway:** Midtrans Snap dan Xendit Invoice (`createCheckout`). Referensi `ord_<id>_<n>` membedakan webhook pesanan dari booking. Jalur QRIS booking tidak diubah.
4. **Menu navigasi selalu tampil.** Katalog usaha tidak punya kategori restoran, jadi rencana "hanya untuk restoran" tidak bisa dipakai.
5. **Papan memperbarui lewat polling** 5 detik, halaman tamu 7 detik.

**Sumber API (dibaca 30 November 2026).** Midtrans Snap: https://docs.midtrans.com/docs/snap-snap-integration-guide , https://docs.midtrans.com/docs/snap-advanced-feature , https://docs.midtrans.com/docs/https-notification-webhooks . Daftar `transaction_status` di halaman notifikasi hanya terbaca lewat ringkasan. Header `X-Override-Notification` tidak disebut untuk Snap, jadi merchant diminta mengisi Payment Notification URL. Xendit Invoice: nama field, `invoice_duration`, dan status dari SDK resmi https://github.com/xendit/xendit-node (folder `invoice`). Halaman referensi API invoice tidak terbaca, dan tidak dikonfirmasi apakah `/v2/invoices` masih disarankan untuk akun baru.

**Belum diuji dengan sandbox sungguhan:** pembuatan halaman bayar dan webhook Midtrans maupun Xendit. Yang ada tes dengan `fetch` palsu dan tes database.

**Diterima sadar:** `expiry` Midtrans tanpa `start_time` dihitung sejak tamu memilih kanal, jadi transaksi bisa dibayar setelah pesanan kedaluwarsa; itu tertangkap sebagai `DUPLICATE`. Dua ketukan bayar yang benar-benar bersamaan bisa membuat dua tautan. Tidak ada cek status ke gateway bila webhook tidak sampai. Pembatalan pesanan kedaluwarsa terjadi saat data dibaca atau ditulis; tidak ditambahkan ke cron.

**Migration:** `20261130000100` sampai `000400`. Sebelum produksi, pastikan tidak ada merchant ber-username `meja`. Terapkan migration sebelum deploy. **Tes DB:** bagian 87 sampai 90.

## 45. Jadwal semua usaha, status bayar, kode pesanan, dan invoice booking

Spek: `docs/superpowers/specs/2026-11-30-jadwal-umum-dan-kode-pesanan-design.md`.

**Putusan:**

1. **Kolom jadwal dipilih otomatis** di `/dashboard/jadwal`: lapangan, lalu meja (`table_mode` TABLE), lalu staf (lebih dari satu aktif), lalu hari. Kolom "Lainnya" hanya muncul bila punya blok yang terlihat. Rentang jam melebar sampai menutup booking di luar jam buka. `PENDING` yang sudah kedaluwarsa tidak digambar (`holdsSlot`).
2. **Empat kelompok status bayar dari satu aturan,** `paymentState` (`src/lib/booking/payment-state.ts`), dipakai di setiap layar. Sisa bayar booking `REQUESTED` adalah harga penuh.
3. **Pencarian kode:** awalan `BK` hanya mencocokkan rentang id. Istilah 6 heksadesimal tanpa awalan juga mencocokkan nama dan WhatsApp. Query selalu memakai `.eq("merchant_id")`.
4. **Invoice booking berbagi penomoran** dengan invoice pesanan meja lewat `invoice_counters`. `next_invoice_number` dan `invoice_seller` dipisahkan dari fungsi pesanan meja, yang perilakunya tidak berubah.
5. **Terbit lewat trigger** `bookings_issue_invoice` saat status menjadi `PAID` atau `paid_on_site_at` terisi. `issue_booking_invoice` juga menerbitkan bila `paid_at` terisi (lunas lalu dibatalkan).
6. **Trigger menelan kegagalan penerbitan** dengan peringatan, supaya update `PAID` dari webhook tidak pernah ter-rollback. Invoice lalu terbit saat pertama dibuka, memakai periode dan `issued_at` saat dibuka.
7. **`issue_booking_invoice` tidak memegang kunci advisory merchant,** karena berisiko deadlock dengan `move_booking_slot`. Kunci baris penghitung dan `unique(merchant_id, number)` sudah cukup.
8. **BK103 dan BK104** sama-sama tampil sebagai halaman 404.
9. **`@page` struk** memakai `{lebar}mm 297mm`, karena panjang diikuti `auto` bukan CSS yang sah.
10. **Struk kasir hanya untuk merchant** (2026-12-02, permintaan pemilik). Halaman pelanggan `/pesanan/[token]/invoice` dan `/meja/status/[token]/invoice` selalu invoice A4, tanpa pilihan format; `?format=` diabaikan. Pilihan A4, struk 80 mm, dan 58 mm tetap di invoice dashboard.

**Migration:** `20261201000100` (panduan halaman jadwal), `000200` (invoice booking), `000300` (`paid_at` dan pengerasan kepemilikan). Wajib diterapkan ke produksi SEBELUM deploy.

## 46. Analitik Sunkist: agregasi SQL per bagian

Spek: `docs/superpowers/specs/2026-12-01-analitik-sunkist-design.md`.

**Putusan:**

1. **Agregasi di SQL.** Satu RPC `security definer` per bagian, dibatasi `auth.uid()`, menggantikan agregasi TypeScript dengan `.limit(20000)` yang diam-diam memotong data merchant besar.
2. **Palet Sunkist hanya untuk grafik.** Kerangka dashboard tetap monokrom (`DESIGN.md` diubah).
3. **Uang masuk** dihitung menurut waktu bayar, mencakup pesanan meja, tetap menghitung booking yang lunas lalu dibatalkan; refund tidak dimodelkan. **Belum tertagih** adalah sisa tagihan booking aktif yang belum lunas.
4. **Seri DP dan DP ditahan** mencakup booking `REQUEST` yang punya DP.
5. **Pendapatan per kanal dihitung ulang dari `bookings`,** bukan `funnel_summary.revenue`.
6. **Ambang sampel:** kurang dari 10 menampilkan "Data belum cukup"; pembanding 0 juga.
7. **`paid_orders`** ditambahkan agar tren uang masuk dibuka oleh booking dan pesanan meja.
8. **Utilisasi meja** hanya untuk `table_mode` TABLE. **Layanan teratas** mengabaikan filter layanan.
9. **Belum tertagih membuka Booking `?bayar=SISA`** ("Sisa belum ditagih"): filter lintas tab dengan syarat persis `analytics_owed` (PAID/CONFIRMED, sisa di tempat > 0, belum ditandai lunas, jadwal lewat, bukan tidak datang), dibaca langsung dari `bookings` karena baris yang sama pindah dari Perlu tindakan ke Riwayat setelah 7 hari. Booking tidak menyaring per layanan, jadi jumlah di tautan hanya tampil tanpa saringan layanan.
10. **Error boundary** memakai `unstable_catchError` dan `unstable_retry` (Next 16.2).
11. **Route CSV** memverifikasi sesi sendiri (di luar matcher proxy), hanya Studio, ekspor parsial, penjaga injeksi rumus.
12. **Gating tetap Studio** (keputusan pemilik, 2026-12-01).

**Migration:** `20261202000100`, `000200`, `000300`. Wajib diterapkan ke produksi SEBELUM deploy. Kode: BK105, `ANALYTICS_*` di `docs/ERROR-CODES.md`.

## 47. Perbaikan keamanan hasil tinjauan 2026-12-01

Temuan: `docs/superpowers/security/2026-12-01-code-review.md`. Rencana dan laporan: `.superpowers/sdd/2026-12-01-perbaikan-keamanan/`.

**Putusan:**

1. **Next 16.4.6 dan zod 4.6.7** karena advisori keamanan. `catchError` dan `retry` yang stabil menggantikan `unstable_catchError` dan `unstable_retry` (mengubah catatan di #46).
2. **Webhook memverifikasi ulang ke gateway sebelum `PAID`.** Midtrans lewat `/v2/{order_id}/status` dengan host sesuai `environment` koneksi tersimpan (DECISIONS #3), Xendit lewat API QR versi `2022-07-31` dan API invoice. Nominal dibandingkan dengan data kita, bukan isi notifikasi.
3. **BK106** untuk ketidakcocokan pasti (bukan PAID, referensi atau nominal beda): dicatat, balas 200 agar tidak dikirim ulang. **BK107** untuk yang tidak bisa diverifikasi atau dibaca (gateway tak terjangkau, jawaban bukan JSON, id pembayaran kosong): balas 503 supaya gateway mengirim ulang dan kegagalan terlihat.
4. **Kunci sandbox ditolak saat `paymentsLiveOnly()`**, yaitu `VERCEL_ENV=production` kecuali `ALLOW_SANDBOX_PAYMENTS=true`. Kodenya BK108. Pada 2026-12-01 produksi punya 1 koneksi Midtrans sandbox aktif; koneksi itu kini dilewati saat menagih.
5. **`sanitizeRedirect` memakai `URL`** dan menolak hasil protocol-relative setelah normalisasi dot-segment.
6. **INSERT `merchants` untuk `authenticated` dibatasi per kolom** (migration `20261203000100`).
7. **Kedaluwarsa QR sama dengan masa tahan booking.** Bayar ditolak bila sisa waktu kurang dari 60 detik; minimum gateway 20 detik.
8. **Cek voucher dan username gagal tertutup.** `rateLimitAllows` membuat pilihan itu eksplisit di tiap pemanggil. IP di-hash dengan `IP_HASH_SALT` (minimal 16 karakter, gagal start bila lebih pendek).
9. **Notifikasi lunas yang oleh API gateway masih dicatat PENDING dibalas 503 BK107, bukan 200 BK106.** API status bisa tertinggal beberapa detik dari notifikasi; 200 akan menghentikan pengiriman ulang dan pembayaran sungguhan hilang. Hanya FAILED, referensi beda, dan nominal beda yang dibalas 200 BK106.
10. **Webhook dari koneksi sandbox diabaikan saat `paymentsLiveOnly()`**: tanpa verifikasi dan tanpa menandai lunas, dicatat BK108, balas 200. Koneksi uji di produksi tidak pernah boleh menghasilkan `PAID`.
11. **CSP ber-nonce** dengan `script-src 'self' 'nonce-...' 'strict-dynamic'`. Semua halaman dinamis (root memanggil `connection()`): pengecualian statis akan meninggalkan temuan ZAP 10055 di `/` dan berisiko nonce basi, dengan harga halaman pemasaran kehilangan cache CDN. `style-src 'unsafe-inline'` dipertahankan, `img-src` dan `media-src` mengizinkan `https:`, host vendor pixel iklan diizinkan.

**Migration:** `20261203000100`. Wajib diterapkan ke produksi SEBELUM deploy. Kode: BK106 sampai BK108 di `docs/ERROR-CODES.md`.

## 48. Metode bayar pilihan pelanggan dan checkout aman saat ramai

Spek: `docs/superpowers/specs/2026-12-02-metode-bayar-design.md`. Audit konkurensi: `docs/superpowers/security/2026-12-02-checkout-concurrency-audit.md`. Rencana dan laporan: `.superpowers/sdd/2026-12-02-metode-bayar/`.

**Putusan:**

1. **`booking_payments`: satu baris per kode bayar.** Referensi `bkp_` + id booking tanpa tanda hubung + `_` + nomor percobaan (maksimal 20 per booking). Pelunasan hanya lewat RPC `settle_booking_payment`; tabel tidak bisa ditulis `anon` maupun `authenticated`.
2. **Masa tenggang 5 menit untuk semua booking `PENDING`** (menyimpang dari keputusan 4 spek, yang membatasinya pada booking yang punya baris pembayaran). Alasan: `booking_holds_slot(status, expires_at)` dipakai constraint dan RPC, jadi satu aturan untuk semua `PENDING` menjaga tanda tangannya. Harga bila salah: slot belum bayar tertahan 5 menit lebih lama. QR dan kode tetap berakhir di `expires_at`.
3. **Peluncuran senyap.** Semua merchant `payment_methods = {qris}` dan `default_payment_method = null`; perilaku merchant `{qris}` tidak berubah.
4. **`unavailable_methods`.** Kanal yang ditolak gateway karena belum aktif (`isChannelInactive`) disembunyikan, bukan dianggap koneksi rusak. QRIS tidak ikut aturan ini dan tetap memakai perilaku lama (`recordChargeRejection`).
5. **Jaring pengaman QRIS identik di TS `availableMethods` dan SQL `start_booking_payment`** (migration `20261204000700`): bila tidak ada metode lain yang layak, `qris` diterima. Ubah keduanya bersama; `99_verify.sql` bagian 103 menguji.
6. **Kunci idempoten** lewat header `Idempotency-Key`: ulang permintaan yang sama tidak membuat booking atau tagihan ganda; ulangan melewati `startBookingPayment` (pakai ulang atau BK113), tidak pernah jalan pintas `payment_url`.
7. **`lock_timeout = '3s'`** pada setiap fungsi yang mengambil `pg_advisory_xact_lock`. SQLSTATE `55P03` dipetakan ke HTTP 503, kode `BUSY`. Pada rate limit, `55P03` berarti tolak (gagal tertutup).
8. **Xendit memakai Payments API v3** (`data.reference_id` dan `data.payment_request_id` di webhook; invoice tetap `external_id` + `id`). Midtrans Snap 404 saat pembatalan dipetakan `UNSUPPORTED` untuk `card`, `alfamart`, `indomaret` karena halaman Snap masih bisa dibayar.
9. **Pembayaran terlambat (`late_paid_at`)** hanya ditandai; booking tetap batal. Muncul di panel booking, kartu Hari ini, dan tab Perlu tindakan selama 30 hari (migration `20261204000800`: `bookings_in_tab('ACTION')` dan `dashboard_tab_counts()`).
10. **Gerbang rilis:** sebelum diumumkan ke merchant, uji sandbox satu per satu untuk setiap metode di setiap gateway (Midtrans dan Xendit). Yang belum teruji sandbox: tipe VA `PAY` Xendit, `mobile_number` OVO.
11. **Kode lama tanpa baris tetap bisa dilunasi** (migration `20261204000900`): booking yang kodenya dibuat aplikasi lama di jendela deploy hanya punya `bookings.payment_reference`; `start_booking_payment` mencatatnya dulu sebagai baris `qris` sebelum kode baru dibuat, jadi kode lama menjadi `SUPERSEDED` dan webhook baru menemukannya lewat referensi.
12. **Notifikasi ulang setelah webhook lama melunasi bukan pembayaran kedua** (migration `20261204000900`): bila booking sudah `PAID`/`CONFIRMED` dengan `payment_reference` sama dengan baris itu, `settle_booking_payment` menandai baris `PAID` dan menjawab `ALREADY` tanpa `late_paid_at`. Referensi lain tetap `DUPLICATE` dengan `late_paid_at`.

**Migration:** `20261204000100`, `000200`, `000300`, `000400`, `000600`, `000700`, `000800`, `000900`. Wajib diterapkan ke produksi SEBELUM deploy. Kode: BK109 sampai BK114 di `docs/ERROR-CODES.md`. Uji konkurensi: `npm run test:concurrency` (setelah `npm run docker:test`).

## 49. Akun demo per sektor dan akun uji pemilik

Spek: `docs/superpowers/specs/2026-12-02-akun-demo-design.md`. Rencana dan laporan: `.superpowers/sdd/2026-12-02-akun-demo/`.

**Putusan:**

1. **Pendekatan B: satu akun demo per sektor** (tujuh), email `demo-<sektor>@demo.marky.invalid`, kata sandi acak yang tidak disimpan.
2. **Pindah akun di server.** `generateLink` lalu `verifyOtp` (`type: "email"`, `token_hash`) pada klien SSR, hanya oleh `demo_role = 'OWNER'` yang diperiksa ulang tiap aksi (BK115).
3. **Kembali hanya lewat login biasa**, tanpa tiket. Sesi demo yang tertinggal tidak pernah bisa membawa ke akun pemilik.
4. **Sandbox per merchant:** `paymentsLiveOnly(env, isDemo)`; pencarian `is_demo` gagal tertutup (galat baca dianggap bukan demo). Merchant sungguhan tetap BK108.
5. **`is_demo` publik** (kolom turunan, boleh dibaca `anon`) untuk pita demo; `demo_role` dicabut dari `anon` supaya OWNER tidak terlihat.
6. **Paket STUDIO dikunci** untuk akun demo dan pemilik (pemilik ikut tiap Buat dan Siapkan ulang).
7. **Reset lewat RPC `reset_demo_merchant` plus penyemai** (`seedDemoMerchant`), tidak transaksional; pemulihan lewat Siapkan ulang. Buat pada akun yang barisnya sudah ada membalas `already_exists` (bukan sukses) supaya penyemaian yang gagal terlihat.
8. **Tanpa rate limit** pada aksi demo: hanya satu pemilik. Harga bila salah: pemilik bisa menekan reset berulang.
9. **Pelanggan contoh tidak pernah dikirimi (C1).** Penyemai menulis `booking_reminder_prefs` dengan semua kanal mati untuk setiap booking contoh, dan dispatch notifikasi (pengingat, dibayar, dibuat, keputusan) melewati nomor berawalan `DEMO_CUSTOMER_PHONE_PREFIX` milik merchant DEMO serta setiap email `.invalid`, termasuk email merchant akun demo (`src/lib/demo/placeholder.ts`).
10. **Sesi demo tidak bisa dijadikan akun tetap (I2, BK118).** Username akun DEMO dikunci trigger `reject_demo_username_change` (hanya service_role), aksi `updatePassword` dan `updateSettings` menolak lebih dulu. Kata sandi tidak bisa dikunci di lapisan data (`auth.updateUser` dari peramban), jadi kata sandi akun demo diputar acak setiap Buat, Siapkan ulang, dan Masuk, dan Masuk mencabut sesi demo lain (`signOut({ scope: "others" })`). Sisa risiko: kata sandi yang disetel sesi demo berlaku sampai pemilik berikutnya masuk atau menyiapkan ulang. Ganti email lewat `auth.updateUser` butuh konfirmasi kotak masuk (`.invalid` tidak menerima surat), dan Siapkan ulang mengembalikan email lewat `updateUserById`.

**Migration:** `20261205000100`, `000200`, `000300`, `000400`. Wajib diterapkan ke produksi SEBELUM deploy. Kode: BK115 sampai BK118 dan `already_exists` di `docs/ERROR-CODES.md`.

## 50. Bahasa merchant: id, en, zh, ja (rilis 1)

Spek: `docs/superpowers/specs/2026-12-02-bahasa-design.md`. Rencana dan laporan: `.superpowers/sdd/2026-12-02-bahasa-rilis-1/`.

**Putusan:**

1. **next-intl tanpa routing.** Bahasa tidak masuk URL: `src/i18n/request.ts` memilih bahasa per permintaan dan memuat katalog per namespace dari `messages/<locale>/<ns>.json` (`messages/id/index.ts` jadi satu daftar namespace dan sumber tipe).
2. **Proxy menulis dua header**: `x-pathname` (untuk menentukan wilayah) dan `x-visitor-locale` (cookie `NEXT_LOCALE`, lalu negara `x-vercel-ip-country`, lalu `Accept-Language`, lalu `id`; bot selalu `id`).
3. **Wilayah merchant dan wilayah pengunjung.** Path `/dashboard` dan `/onboarding` memakai `merchants.locale`, kosong jatuh ke `x-visitor-locale`. Semua halaman lain (landing, halaman publik, `/pesanan`, `/meja`, masuk dan daftar) tetap `id` di rilis 1; tidak ada teks pengunjung yang berubah.
4. **`merchants.locale` di-backfill `id`** untuk merchant yang sudah ada (mereka memakai Indonesia selama ini). Merchant baru mengambil bahasa pengunjung saat mendaftar. Migration `20261206000100`.
5. **Terjemahan AI, tinjauan penutur asli menyusul.** Katalog en, zh, dan ja ditulis AI dan diperiksa ulang AI kedua terhadap `messages/GLOSSARY.md` (Task 13). Teks `id` identik dengan teks lama (tes snapshot SHA-256 untuk panduan).
6. **Galat dicari balik.** Skema Zod dan peta galat tetap menghasilkan teks Indonesia (dipakai juga API dan halaman pengunjung). `src/lib/i18n-errors.ts` mencari kunci katalog `errors.*`/`validation.*` dari teks Indonesia atau kode, lalu menerjemahkannya; teks tak dikenal jatuh ke kunci cadangan, tidak pernah teks mentah Postgres. Harga bila salah: pesan berinterpolasi yang tidak cocok tampil Indonesia.
7. **Angka polos sebagai argumen** (`{count}`); trik plural hanya untuk `en`. Di `id`/`zh`/`ja` bentuk `other {#}` mengelompokkan digit (1000 menjadi 1.000), jadi tidak dipakai (`plain-numbers.test.ts`).
8. **Dokumen invoice tetap Indonesia** (`InvoiceA4`, `Receipt`, `labels.ts`): dokumen untuk pelanggan, bukan UI merchant.
9. **Header ekspor CSV analitik dan data tetap Indonesia**: isi berkas unduhan, bukan UI. Hanya badan galat JSON-nya yang diterjemahkan.
10. **Tes penjaga:** kesetaraan kunci dan argumen ICU empat bahasa (`messages.test.ts`), tidak ada teks JSX tertulis langsung (`no-hardcoded-text.test.ts`) dan semua direktori merchant terdaftar di `extracted-dirs.ts`, tidak ada kalimat Indonesia tanpa kunci di aksi/toast (`no-untranslated-actions.test.ts`).
11. **Cakupan rilis 2:** halaman pengunjung dan landing (`/en`), `bookings.locale`/`orders.locale` dan pesan pelanggan (email, WhatsApp, pengingat, invoice) dalam bahasa pelanggan, bahasa di `/api/*` untuk pengunjung, tinjauan penutur asli.

**Migration:** `20261206000100`. Wajib diterapkan ke produksi SEBELUM deploy. Kode galat tidak berubah; pemetaan terjemahan dicatat di `docs/ERROR-CODES.md`.

## 51. Bahasa pengunjung (rilis 2)

Spek: `docs/superpowers/specs/2026-12-02-bahasa-design.md`. Rencana dan laporan: `.superpowers/sdd/2026-12-02-bahasa-rilis-2/`.

**Putusan:**

1. **Urutan pemilihan bahasa halaman.** Prefix `/en`, lalu cookie `NEXT_LOCALE`, lalu negara `x-vercel-ip-country` (selain ID menjadi `en`), lalu `Accept-Language`, lalu `id`. Bot selalu `id` supaya indeks tidak bergantung lokasi perayap. Untuk `/api/*`: `locale` di body, lalu urutan yang sama dengan halaman (cookie, negara, `Accept-Language`, `id`), supaya galat tidak berbeda bahasa dengan halaman yang memanggilnya. Ini menyimpang dari spek (yang melewatkan negara) setelah tinjauan akhir menemukan pengunjung luar negeri dengan browser berbahasa lain melihat halaman English tetapi galat Indonesia.
2. **Pengalihan hanya untuk `/` dan `/untuk/<slug dikenal>`**, status 302, `Cache-Control: private, no-store`, `Vary: Cookie, Accept-Language` (negara tidak masuk `Vary`; `private, no-store` sudah mencegah cache bersama). Slug tak dikenal tidak dialihkan (404). Halaman lain tidak pernah dialihkan, hanya dirender dalam bahasa terpilih.
3. **Domain sendiri tidak memakai `/en`.** Bahasa di domain merchant ditentukan cookie dan header yang sama, tanpa awalan path.
4. **Namespace pengunjung hanya `id` dan `en`**, tidak pernah `zh`/`ja` (`messages/id/visitor.ts`, `VISITOR_NAMESPACES`). Pengunjung bahasa Mandarin atau Jepang melihat `en`.
5. **Provider akar membungkus semua path.** Provider next-intl ada di layout akar, bukan per wilayah, karena komponen halaman publik dipakai ulang di pratinjau `/dashboard/halaman` dan invoice dashboard; provider per wilayah membuat komponen yang sama gagal di salah satunya. Pratinjau dan teks pengunjung yang dirender dari wilayah merchant wajib menerima locale `id`/`en` eksplisit.
6. **Invoice mengikuti `bookings.locale`/`orders.locale`**, juga saat dibuka merchant di dashboard (bahasa pelanggan, bukan bahasa dashboard). Akibatnya merchant `zh` melihat invoice Inggris untuk pelanggan `en`. Struk pesanan meja untuk kasir tetap `id`.
7. **Pesan ke pelanggan mengikuti `bookings.locale`** (email, WhatsApp, web push, pengingat; kosong: `id`). Pesan ke merchant tetap mengikuti `merchants.locale`.
8. **`/syarat` dan `/privasi` tetap Indonesia** (hanya teks hukum Indonesia yang mengikat), dengan catatan berbahasa Inggris di atasnya untuk pengunjung `en`. Direktori itu sengaja tidak ada di `extracted-dirs.ts`.
9. **Kedaluwarsa voucher dikenali lewat kode galat**, bukan teks: `/api/vouchers/check` kini menyertakan `code` di semua badan galat.
10. **Terjemahan en dibuat AI, tinjauan penutur asli menyusul.**

**Migration:** `20261207000100` (`p_locale` pada RPC booking dan pesanan, `en` masuk `reserved_usernames`, kolom `bookings.locale`/`orders.locale`). Wajib diterapkan ke produksi SEBELUM deploy; sudah diterapkan ke produksi 2026-12-03.

## 52. Teks landing ditulis ulang (2026-12-19)

1. **Teks landing dan `/untuk/*` menyimpang dari papan `docs/design/landing/`.** Pemilik meminta kalimat yang lebih wajar dan tidak terasa buatan AI. Slogan dan penutup yang berulang di tiap halaman ("masuk sendiri", "Cara bayar dipilih per layanan") diganti kalimat biasa. Tata letak tidak berubah. `messages/*/landing.json` dan `messages/*/industries.json` adalah sumber teksnya.
2. **Judul dan H1 memakai kata yang dicari orang**, misalnya "aplikasi booking salon", karena nama merek belum dicari. Riset kata kuncinya disimpan pemilik di luar repo karena repo ini publik.
3. **WhatsApp tetap disebut "segera hadir"**, dan tidak ada klaim atau testimoni baru.

## 53. Simbol logo diganti "Lingkar" (2026-12-19)

1. **Simbol "Cap m" diganti "Lingkar"**: huruf m yang dilingkari spidol, seperti orang menandai tanggal di kalender. Pemilik menilai Cap m membosankan dan terasa buatan AI. Sembilan arah ditimbang di https://claude.ai/artifact/PdFGNLVPzARKkNDBEJkNtL.
2. **Pilihan ini sementara.** Pemilik belum sepenuhnya suka. Karena itu bentuknya tetap satu sumber di `src/lib/brand/mark.ts`: ganti di sana, jalankan `npm run brand:icons`, lalu buat ulang gambar pemasaran.
3. **Aturan lain tidak berubah**: satu warna, tanpa coral di favicon dan dashboard, tulisan "marky" General Sans 700.
4. **Risiko yang belum dicek:** kemiripan merek di PDKI DJKI. Sekilas simbolnya juga bisa terbaca seperti tanda "@".

## 54. Persiapan rilis tanpa paket berbayar (2026-12-19)

1. **Cek password bocor dilakukan app sendiri** (`src/lib/auth/leaked-password.ts`) karena versi Supabase hanya ada di paket Pro. Hanya 5 karakter pertama hash SHA-1 yang dikirim ke Pwned Passwords. Gagal terbuka: layanan mati tidak menghalangi pendaftaran. Panggilan langsung ke API Auth Supabase tidak ikut dicek.
2. **Vercel Web Analytics hanya di landing** (`(marketing)/layout.tsx`), supaya token pesanan di URL tidak pernah terkirim.
3. **Sitemap hanya memuat merchant dengan layanan aktif.** Halaman kosongnya sendiri tetap bisa dibuka.
4. **Cadangan terenkripsi di luar Supabase** lewat repo GitHub privat, bukan basis data kedua: salinan yang terus ditimpa ikut menyalin data yang rusak atau terhapus. Panduan di `docs/BACKUP.md`.
