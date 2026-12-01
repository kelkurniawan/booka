# Pilih metode bayar seperti marketplace, dengan checkout yang aman saat ramai

Tanggal: 2026-12-02. Status: Disetujui pemilik 2026-12-01, diimplementasikan.

Papan Claude Design: https://claude.ai/artifact/7JGHeh8wQ9ne85GyuPvFkZ (salinan lokal
`docs/design/pembayaran/`: `Main` pelanggan, `Pengaturan` merchant, `Sistem` alur dan data).
Audit konkurensi yang menjadi dasar bagian keamanan: `docs/superpowers/security/2026-12-02-checkout-concurrency-audit.md`.

## Maksud

Pelanggan merchant memilih sendiri cara bayar seperti checkout Shopee atau Tokopedia, bukan
hanya QRIS. Merchant menentukan metode yang diterima dan boleh memasang satu metode utama.
Uang tetap langsung ke akun gateway merchant. Pemilik juga mensyaratkan checkout tetap benar saat
banyak orang membayar bersamaan: tidak ada booking ganda, tagihan ganda, kunci database yang
menggantung, atau pembayaran yang hilang.

## Tujuan

- Halaman bayar pelanggan sesuai papan `Main`: daftar metode berkelompok (QRIS, Virtual Account,
  dompet digital, kartu dan gerai), metode utama terpilih otomatis bila merchant memasangnya
  dengan tombol "Pilih metode lain", tanpa metode utama pelanggan memilih dari daftar.
- Pendekatan C (dipilih pemilik): QRIS, nomor VA, dan dompet digital tampil di halaman Marky;
  kartu dan gerai (Alfamart, Indomaret) lewat halaman gateway.
- Pengaturan merchant sesuai papan `Pengaturan` di `/dashboard/payments`: saklar per metode, metode
  yang tidak didukung gateway nonaktif dengan alasannya, pilihan metode utama atau tanpa metode utama,
  pratinjau, dan larangan menyimpan tanpa satu metode aktif pun.
- Berlaku untuk pembayaran booking (DP dan bayar penuh). Pesanan meja tetap memakai halaman gateway
  seperti sekarang, tetapi ikut perbaikan konkurensinya.
- Semua temuan F1 sampai F10 audit konkurensi dan prasyarat P1 sampai P3 tertutup, dibuktikan oleh
  suite uji konkurensi terhadap Postgres sungguhan.

## Bukan tujuan

- Stripe dan mata uang selain rupiah (rencana berikutnya).
- Refund otomatis. Pembayaran yang datang setelah booking batal ditandai jelas untuk dikembalikan
  manual oleh merchant.
- Menyimpan kartu, cicilan, atau paylater.
- Pembayaran ke Marky (langganan): ditunda pemilik.

## Anti-tujuan

- Pelanggan membayar tetapi tidak punya booking dan tidak ada jejak yang terlihat merchant.
- Dua kode bayar aktif untuk satu booking tanpa salah satunya bisa dilunasi dengan benar.
- Satu merchant yang ramai memperlambat merchant lain.
- Marky melihat atau menyimpan data kartu.

## Pendekatan yang ditimbang

| Pendekatan | Untung | Rugi |
| --- | --- | --- |
| A. Daftar di Marky, metode non-QRIS lewat halaman gateway | Paling cepat | Sebagian besar pelanggan meninggalkan Marky |
| B. Semua di halaman Marky termasuk kartu | Paling mulus | Beban keamanan kartu naik, kerja terbanyak |
| **C. Hibrida (dipilih)** | QRIS, VA, dompet digital terasa seperti marketplace; kartu tetap di halaman gateway | Tiap metode inline butuh adapter API gateway sendiri |

## Model data

- `merchant_settings.payment_methods text[]` (metode aktif, bawaan `{qris}` agar perilaku lama tetap)
  dan `merchant_settings.default_payment_method text null` (harus anggota `payment_methods`, dicek
  constraint). Nilai metode dari satu katalog: `qris`, `va_bca`, `va_bni`, `va_bri`, `va_mandiri`,
  `va_permata`, `gopay`, `shopeepay`, `dana`, `ovo`, `card`, `alfamart`, `indomaret`. Katalog TS dan
  daftar SQL wajib identik (tabel kasus yang sama, pola `court_price`).
- `payment_method_limits` (gateway, metode, minimal, maksimal, metode tersedia): menggantikan batas
  QRIS Rp1.500 sampai Rp10 juta yang berlaku untuk semua.
- `booking_payments` (P1), mirip `order_payments`: satu baris per kode bayar. Kolom inti: `merchant_id`,
  `booking_id`, `method`, `provider`, `reference` unik, `amount`, `status`
  (`CREATING`, `PENDING`, `PAID`, `EXPIRED`, `FAILED`, `SUPERSEDED`), `display jsonb` (isi yang
  ditampilkan: string QR, nomor VA dan bank, tautan aplikasi, URL halaman gateway; tanpa rahasia),
  `expires_at`, `paid_at`, `gateway_txn`. RLS: merchant membaca miliknya, `anon` tidak punya hak,
  tulis hanya lewat RPC `security definer` untuk `service_role`.
- `bookings.payment_method` (metode yang melunasi), `bookings.late_paid_at` (F1, hanya ditulis
  `service_role`). `bookings.payment_reference` tetap untuk kompatibilitas, menunjuk kode aktif terakhir.

## Alur

1. Pelanggan memilih metode di `/pesanan/[token]` lalu `POST /api/pesanan/[token]/bayar` dengan
   `method`. Server memeriksa metode aktif untuk merchant, gateway mendukungnya, nominal dalam batas
   metode, koneksi bukan sandbox di produksi, booking masih bisa dibayar (sisa waktu minimal 60 detik).
2. RPC `start_booking_payment(booking, method)` di bawah kunci baris booking dan `lock_timeout`:
   bila sudah ada kode `PENDING` untuk metode yang sama dan belum kedaluwarsa, kembalikan kode itu
   (ketuk dua kali tidak membuat tagihan kedua); bila metode lain, tandai kode lama `SUPERSEDED`
   (tetap bisa dilunasi bila uangnya sudah masuk, P2) lalu buat baris `CREATING`.
3. Panggilan gateway di luar transaksi database, dengan batas waktu fetch. Sukses: baris jadi
   `PENDING` dengan `display`. Gagal: baris `FAILED`, pesan Indonesia. Baris `CREATING` yang lebih tua
   dari batas waktu dianggap gagal sehingga pelanggan bisa mencoba lagi (F5).
4. Saat kode lama digantikan, adapter meminta gateway membatalkan atau mengedaluwarsakan kode itu bila
   gateway menyediakannya (P2).
5. Webhook menemukan baris `booking_payments` lewat `reference` (P1), memverifikasi ulang ke gateway
   (aturan keamanan yang sudah ada), lalu `settle_booking_payment(payment, amount, txn)` dengan kunci
   baris: idempoten, satu transisi `PAID` (P3), menulis `payment_method`. Bila booking sudah batal,
   pembayaran tetap dicatat dan `late_paid_at` diisi (F1).

## Keamanan konkurensi (wajib, dari audit)

- F1: catatan `late_paid_at` dan tampilan "Dibayar setelah dibatalkan, kembalikan dana" di panel
  booking; reaper menunda pembatalan booking yang punya kode `PENDING` selama 5 menit setelah
  `expires_at`, dan `booking_holds_slot` memakai masa tenggang yang sama agar ketersediaan konsisten.
- F2: batal oleh merchant atas booking `PENDING` yang punya kode aktif meminta gateway membatalkan kode
  dulu; bila gagal, merchant diberi peringatan.
- F3, F4: pesanan meja memakai kembali checkout aktif untuk ketukan ganda, membatalkan tautan gateway
  saat bayar di kasir, batal, atau ganti cara bayar, dan kedaluwarsa tautan tidak melewati pesanan.
- F5: batas waktu pada semua panggilan gateway; klaim lama dipulihkan.
- F6: `lock_timeout` singkat di setiap RPC yang mengambil kunci merchant, dipetakan ke kode galat
  "Sedang ramai, coba lagi" (HTTP 503) agar antrean tidak menahan koneksi semua tenant.
- F7: batas laju diserialkan per kunci (upsert penghitung atomik atau kunci transaksi per kunci).
- F8: `POST /api/bookings` menerima kunci idempoten dari klien; kiriman ulang mengembalikan booking yang
  sama.
- F9, F10: urutan kunci reaper konsisten (atau `skip locked`), dan tulisan setelah charge memakai
  filter status.
- F11: indeks `created_at` untuk tabel percobaan yang dipangkas. F12 dan F13 dicatat, tidak diubah.

## Pengujian

- `99_verify.sql` bagian baru: katalog metode, constraint metode utama, hak akses `booking_payments`,
  `start_booking_payment` dan `settle_booking_payment` (idempoten, `late_paid_at`, kode digantikan
  yang tetap bisa lunas, batas waktu kunci), grace reaper.
- Suite konkurensi baru (rencana uji S1 sampai S20 di audit): skrip Node dengan `pg`, banyak koneksi
  paralel ke Postgres `docker:test`, `npm run test:concurrency`. Invarian: satu booking per slot, kuota
  voucher tidak terlampaui, satu transisi `PAID`, tanpa 40P01, setiap panggilan selesai di bawah 5 detik.
- Tes unit adapter per metode per gateway (bentuk permintaan dan jawaban dari dokumen resmi), seam route.
- Sebelum rilis ke merchant pertama: satu pembayaran sandbox per metode utama per gateway di preview.

## Diserahkan ke builder

- Endpoint gateway persis per metode (Midtrans Core API `bank_transfer`, `echannel`, `gopay`,
  `shopeepay`, Snap `enabled_payments` untuk kartu dan gerai; Xendit API VA, e-wallet, QR, Invoice
  `payment_methods`), dari dokumen resmi dengan URL dicatat. OVO lewat Xendit butuh nomor HP:
  pakai `customer_whatsapp` booking.
- Nilai `lock_timeout` dan batas waktu fetch, asalkan tes konkurensi lulus.
- Urutan tugas.

## Keputusan pemilik

- Pendekatan C, metode utama opsional, daftar lengkap bila tanpa metode utama (2026-12-02).
- Pembayaran ke Marky ditunda; fokus pembayaran merchant.

## Keputusan builder check (keputusan penulis spek, boleh dikoreksi pemilik)

1. **Matriks metode per gateway** (sesuai papan `Pengaturan`):
   - Midtrans: `qris` (Core API, inline), `va_bca`/`va_bni`/`va_bri`/`va_permata` (Core API `bank_transfer`, inline), `va_mandiri` (Core API `echannel`, inline: kode perusahaan dan kode bayar ditampilkan seperti nomor VA), `gopay`, `shopeepay` (Core API, tautan aplikasi plus QR untuk komputer), `card`/`alfamart`/`indomaret` (Snap dengan `enabled_payments` satu metode, halaman gateway).
   - Xendit: `qris` (inline), `va_bca`/`va_bni`/`va_bri`/`va_mandiri`/`va_permata` (VA sekali pakai dengan nominal tepat, inline), `shopeepay`/`dana`/`ovo` (e-wallet charge; OVO dorong ke nomor HP `customer_whatsapp`, lainnya tautan aplikasi), `card`/`alfamart`/`indomaret` (Invoice dengan `payment_methods` satu metode, halaman gateway). GoPay tidak tersedia di Xendit.
   - `payment_method_limits` diisi migration dari dokumen resmi (statis). Aktivasi kanal per akun merchant tidak bisa diketahui di muka: bila gateway menolak karena kanal belum aktif, metode itu ditandai tidak tersedia untuk merchant tersebut (dengan pesan di Pengaturan) dan pelanggan diminta memilih metode lain. Penolakan ini tidak menandai koneksi rusak.
2. **Metode halaman gateway** tetap satu baris `booking_payments` dengan `display.url`. Webhook memetakan notifikasi Core API, Snap, VA, e-wallet, dan Invoice ke baris lewat `reference`, lalu verifikasi ulang dengan fungsi yang sama.
3. **Migrasi data:** migration membuat baris `booking_payments` untuk booking `PENDING` yang sudah punya `payment_reference`. Webhook juga mencari lewat `bookings.payment_reference` bila baris tidak ada, agar notifikasi dari aplikasi lama tidak hilang selama jendela deploy.
4. **Masa tenggang:** berlaku untuk booking `PENDING` yang punya baris `PENDING` atau `SUPERSEDED`. `booking_holds_slot` menjadi satu-satunya sumber aturan untuk constraint, reaper, dan semua RPC ketersediaan (`get_booked_ranges` dan kawan-kawan); builder memastikan tidak ada pembacaan yang memakai aturan sendiri. Halaman `/pesanan` selama masa tenggang menampilkan "Menunggu konfirmasi pembayaran".
5. **Batal saat kode aktif:** batal oleh merchant tetap berjalan; bila gateway tidak bisa membatalkan kode (misalnya QR Xendit), merchant diberi tahu bahwa pembayaran yang terlanjur masuk akan ditandai untuk dikembalikan. Kode yang digantikan dan tidak bisa dibatalkan tetap bisa dilunasi sampai kedaluwarsa.
6. **Pembayaran terlambat:** hanya tanda `late_paid_at` (booking tetap batal, tidak dipulihkan), tanpa invoice dan tanpa kejadian funnel `PAID`. Muncul di panel booking dan di tab Perlu tindakan sebagai "Kembalikan dana".
7. **Kunci idempoten:** hanya `POST /api/bookings`, header `Idempotency-Key` dari klien, parameter RPC baru ber-default null, unik per `(merchant_id, key)` selama 24 jam. Kiriman ulang dengan kunci sama mengembalikan booking asli apa pun isinya (selisih dicatat di log). Booking manual tidak memakainya.
8. **Gateway aktif:** metode dibatasi oleh `active_payment_provider`. Saat merchant ganti gateway, metode tersimpan yang tidak didukung tetap tersimpan tetapi tampil nonaktif; bila tidak tersisa satu pun, `qris` dipakai. Merchant lama mendapat `{qris}` sehingga tidak ada yang berubah sampai mereka menyalakan metode lain (peluncuran senyap).
9. **Suite konkurensi wajib lulus** sebelum merge, termasuk S14, S16, S17 yang di audit masih gagal.
10. **Gerbang rilis:** karena merchant lama tetap `{qris}`, fitur bisa dirilis sebelum uji sandbox, tetapi metode baru tidak diumumkan sebelum satu pembayaran sandbox per metode utama per gateway lulus di preview.

## Penyimpangan saat implementasi

- Masa tenggang 5 menit berlaku untuk semua booking `PENDING`, bukan hanya yang punya baris pembayaran (keputusan 4), agar tanda tangan `booking_holds_slot` tetap.
- Xendit memakai Payments API v3, bukan API QR dan invoice terpisah.
- Jaring pengaman QRIS juga ada di SQL `start_booking_payment` (migration `20261204000700`), sama dengan `availableMethods` di TS.
- Pembayaran terlambat juga masuk tab Perlu tindakan lewat `bookings_in_tab` dan `dashboard_tab_counts` (migration `20261204000800`).

Lihat DECISIONS #48.
