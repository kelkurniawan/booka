# Akun demo per sektor dan akun uji pemilik

Tanggal: 2026-12-02. Status: Disetujui pemilik 2026-12-02, diimplementasikan.

## Maksud

Pemilik Marky mendemokan produk ke calon merchant: seluruh alur pelanggan (halaman publik, pilih
jadwal, pilih metode bayar, bayar) lalu dashboard (booking masuk, jadwal, invoice, analitik, pesanan
meja, lapangan, dan seterusnya), untuk sektor usaha calon merchant itu. Demo tidak boleh memakai uang
sungguhan dan tidak boleh terhalang batas paket. Akun `michael-kurniawan` dipakai pemilik juga untuk
menguji fitur di produksi dengan pembayaran sandbox.

## Tujuan

- Tujuh akun demo permanen, selalu siap, satu per sektor: `demo-salon`, `demo-barbershop`,
  `demo-restoran` (termasuk pesan dari meja), `demo-lapangan`, `demo-klinik`, `demo-fotografer`,
  `demo-kelas`. Masing-masing punya halaman publik, tema, layanan, staf atau lapangan atau meja dan
  menu, voucher dan banner, serta riwayat booking contoh 30 hari supaya Hari ini, Jadwal, Analitik,
  dan invoice terisi.
- `michael-kurniawan` menjadi akun pemilik demo: dari dashboard-nya pemilik bisa membuat akun demo
  yang belum ada, masuk ke akun demo mana pun dengan satu ketukan, menyiapkan ulang data akun demo
  ke keadaan awal, dan kembali ke akunnya sendiri.
- Pembayaran sandbox diterima di produksi khusus untuk akun demo dan `michael-kurniawan`. Merchant
  sungguhan tetap ditolak sandbox (BK108).
- Halaman publik akun demo menampilkan pemberitahuan "Akun demo" supaya pengunjung sungguhan tidak
  memesan.

## Bukan tujuan

- Impersonasi akun merchant sungguhan. Pindah akun hanya ke akun bertanda demo.
- Akun demo untuk merchant (calon merchant tidak login ke akun demo sendiri; pemilik yang
  mengoperasikan, atau menyerahkan HP di halaman publik).
- Menyembunyikan akun demo dari statistik platform (belum ada statistik platform).
- Nomor WhatsApp atau email demo khusus: notifikasi berjalan seperti merchant biasa, ke nomor yang
  diisi saat booking.

## Anti-tujuan

- Siapa pun selain pemilik bisa berpindah ke akun lain.
- Sesi akun demo yang tertinggal di HP calon merchant bisa dipakai masuk ke akun pemilik.
- Kunci sandbox atau koneksi sandbox merchant sungguhan lolos di produksi.
- Reset demo menyentuh data merchant lain.

## Pendekatan yang ditimbang (dipilih pemilik: B)

| Pendekatan | Untung | Rugi |
| --- | --- | --- |
| A. Satu akun `michael-kurniawan` yang diganti sektornya | Satu login, satu tautan | Satu sektor sekaligus, tiap ganti menghapus data demo |
| **B. Satu akun demo permanen per sektor (dipilih)** | Semua sektor selalu siap, tautan masing-masing | Tujuh akun dan username, perlu tombol siapkan ulang |
| C. Semua sektor dalam satu halaman | Tanpa akun tambahan | Tidak mirip merchant sungguhan; `table_mode` berlaku seakun |

Cara pindah akun (keputusan penulis, pemilik menjawab "proceed" tanpa memilih): pindah dari
`michael-kurniawan` dengan satu ketukan, bukan login terpisah per akun.

## Model data

- `merchants.demo_role text null`, CHECK `in ('OWNER', 'DEMO')`. Hanya ditulis `service_role`
  (tidak ada grant update untuk `authenticated`; pastikan grant INSERT per kolom `merchants` dari
  `20261203000100` tidak memuatnya). `michael-kurniawan` diisi `OWNER` lewat SQL saat rilis.
- `merchants.demo_sector text null` untuk akun `DEMO`: salah satu dari tujuh sektor di atas.

## Alur

1. Panel "Akun demo" di Pengaturan, hanya tampil untuk `demo_role = 'OWNER'`: daftar tujuh sektor
   dengan status (belum dibuat, siap), tautan halaman publik, dan tombol Buat, Masuk, Siapkan ulang.
2. Buat: server action (sesi pemilik diverifikasi `getUser()`, `demo_role = 'OWNER'` dicek di
   server) memanggil Supabase Admin `createUser` dengan email yang tidak pernah menerima surat
   (`demo-<sektor>@demo.invalid` atau sejenis; builder memastikan GoTrue menerimanya) dan kata sandi
   acak yang tidak disimpan, lalu mengisi `demo_role = 'DEMO'`, `demo_sector`, username, lalu
   menjalankan Siapkan ulang.
3. Masuk: server action yang sama memverifikasi pemilik, memastikan target `demo_role = 'DEMO'`,
   lalu membuat sesi akun demo lewat Admin `generateLink` (magic link, tanpa email terkirim) dan
   `verifyOtp` dengan `token_hash` di server, sehingga cookie sesi berganti ke akun demo. Arahkan ke
   `/dashboard`.
4. Di akun demo, bilah atas dashboard menampilkan "Mode demo: <sektor>" dengan tombol "Kembali ke akun
   utama". Tombol itu mengeluarkan sesi demo lalu membuka `/masuk?next=/dashboard`; pemilik masuk lagi
   seperti biasa. Tidak ada tiket kembali: browser yang memegang sesi demo (bisa HP calon merchant)
   tidak pernah bisa menjadi akun pemilik tanpa kata sandi atau login Google pemilik.
5. Siapkan ulang: menghapus data operasional akun demo itu saja (booking, pesanan meja, pembayaran,
   invoice, kejadian funnel, voucher, banner) lalu menulis ulang preset sektornya: profil dan tema,
   layanan dari template `src/lib/business/catalog.ts` yang diperkaya, staf (salon, barbershop,
   klinik), lapangan dan harga jam ramai (lapangan), denah, meja, menu, pengaturan pesan dari meja
   (restoran), voucher publik, banner, metode bayar (beberapa metode aktif agar pemilihan metode
   terlihat), dan booking contoh 30 hari ke belakang dan 7 hari ke depan dengan status campuran
   (lunas, DP, bayar di tempat, batal, tidak datang). Semua query difilter `merchant_id` akun demo.
6. Pembayaran sandbox: aturan "produksi menolak sandbox" menjadi per merchant. Produksi menerima
   sandbox bila merchant `demo_role is not null` (OWNER atau DEMO). Berlaku di semua titik yang kini
   memakai `paymentsLiveOnly()`: `findChargeProvider`, `assertChargeAllowed`, `saveManualKey`,
   `startOrderCheckout`, dan cek sandbox di webhook (booking dan pesanan meja).
7. Koneksi gateway akun demo: Siapkan ulang menyalin koneksi SANDBOX `michael-kurniawan` (baris
   `payment_connections` dan kredensial terenkripsi) ke akun demo bila akun demo belum punya, supaya
   pemilik cukup sekali memasang kunci sandbox. Webhook sandbox memakai URL produksi yang sama.
8. Halaman publik akun demo: pita "Akun demo Marky. Pesanan di sini tidak diproses sungguhan." lewat
   token tema (aturan `resolveTheme`). `/pesanan` akun demo juga memuatnya.

## Keamanan

- Semua aksi demo memverifikasi sesi dengan `getUser()` di server dan membaca `demo_role` lewat
  admin client difilter id pengguna; tidak pernah mempercayai input klien soal peran.
- Target pindah selalu dicek `demo_role = 'DEMO'`; tidak ada jalur ke akun tanpa tanda demo.
- Kembali ke akun pemilik selalu lewat login biasa (lihat Alur 4).
- Batas laju untuk aksi Buat dan Siapkan ulang (misalnya 20 per jam per pemilik).
- Sitemap tidak memuat akun demo (opsional, builder memutuskan bila sitemap memuat merchant).

## Pengujian

- `99_verify.sql` bagian baru: CHECK `demo_role`, `authenticated` tidak bisa menulis `demo_role`
  dan `demo_sector`, RPC reset hanya untuk `service_role`.
- Unit test: aturan sandbox per merchant (merchant biasa di produksi ditolak, DEMO dan OWNER
  diterima, preview dan dev seperti sekarang), penolakan pindah ke akun non-demo,
  penolakan pengguna non-OWNER, preset tiap sektor lolos validasi skema yang sama dengan editor.
- Uji nyata setelah rilis: pemilik membuat tujuh akun, masuk ke tiap akun, satu pembayaran sandbox per
  sektor, kembali ke akun utama.

## Diserahkan ke builder

- Isi preset tiap sektor (nama usaha, layanan, harga, foto contoh dari aset yang sudah ada atau tanpa
  foto), selama tiap fitur sektor itu terlihat.
- Cara menyisipkan booking contoh (RPC khusus `service_role` atau insert admin) asalkan constraint dan
  trigger (invoice, kuota) tetap berlaku.
- Letak panel di Pengaturan atau halaman `/dashboard/demo`.

## Keputusan builder check (keputusan penulis, boleh dikoreksi pemilik)

1. **Kembali ke akun utama lewat login ulang**, bukan tiket di cookie: tiket di browser yang sama
   dengan sesi demo membuat siapa pun yang memegang HP bisa menjadi pemilik (anti-tujuan).
2. **Koneksi sandbox disalin dengan dekripsi lalu enkripsi ulang** untuk merchant demo
   (`secret-box` mengikat ciphertext ke merchant, provider, dan kolom), termasuk `webhook_token`.
   Semua koneksi SANDBOX ACTIVE milik pemilik disalin, `active_payment_provider` ikut pemilik. Koneksi
   demo ditimpa tiap Siapkan ulang. Bila pemilik belum punya koneksi sandbox aktif: data demo tetap
   disiapkan, panel menampilkan "Pasang kunci sandbox di akun utama dulu".
3. **Aturan sandbox per merchant**: `paymentsLiveOnly(env, isDemo)`; setiap pemanggil (`charge-booking.ts`,
   `booking-payment.ts`, `orders/checkout.ts`, `orders/webhook.ts`, `api/webhooks/[provider]`,
   `dashboard/payments/actions.ts` dan `page.tsx`) membaca `merchants.demo_role` merchant yang
   bersangkutan. `ALLOW_SANDBOX_PAYMENTS=true` tetap mengizinkan semua. Halaman Pembayaran akun demo
   dan pemilik menampilkan sandbox seperti di preview.
4. **Paket**: akun demo dan pemilik dikunci STUDIO saat dibuat dan saat Siapkan ulang, terlepas dari
   `EARLY_ACCESS_FREE`. Batas lain (50 booking manual per 24 jam, kuota) berlaku seperti biasa;
   booking contoh disisipkan `service_role` dan tidak lewat batas itu.
5. **Pembuatan akun**: Admin `createUser` dengan `email_confirm: true`, email
   `demo-<sektor>@demo.marky.invalid`. Bila GoTrue menolaknya di produksi, aksi Buat menampilkan galat
   dan pemilik memberi domain lain (satu-satunya hal yang bisa kembali ke pemilik). Aksi Buat mengisi
   `username`, `onboarded_at`, `demo_role`, `demo_sector`, dan tier lewat `service_role`. Tujuh
   username `demo-*` masuk `reserved_usernames` agar tidak bisa diklaim orang lain; `service_role`
   menulis username langsung tanpa jalur klaim.
6. **Siapkan ulang** memakai satu RPC `reset_demo_merchant(p_merchant_id)` khusus `service_role` yang
   menolak merchant tanpa `demo_role = 'DEMO'`, lalu menghapus dalam satu transaksi seluruh data
   operasional dan katalog merchant itu (booking beserta `booking_payments`, invoice dan
   `invoice_counters`, pesanan meja, `notification_log`, kejadian funnel, push, voucher, banner,
   layanan, staf, lapangan, denah, menu). Nomor invoice mulai dari awal lagi. Preset kemudian ditulis
   aplikasi dengan admin client yang selalu difilter `merchant_id` akun demo.
7. **Sitemap dan anon**: sitemap mengecualikan `demo_role is not null`. Pita "Akun demo" dibaca lewat
   grant SELECT kolom `demo_role` untuk `anon` (nilai ini bukan rahasia).

## Penyimpangan saat implementasi

- Tidak ada tiket kembali: kembali ke akun pemilik hanya lewat login biasa (sesi demo tidak pernah bisa membawa ke akun pemilik).
- Bendera publik `is_demo` (kolom turunan `demo_role = 'DEMO'`, boleh dibaca `anon`) menggantikan pembacaan `demo_role` oleh publik, supaya identitas OWNER tidak terlihat. `demo_role` dicabut dari `anon`.
- Migration tambahan `20261205000200` (kunci panduan halaman demo) di luar rencana awal.
