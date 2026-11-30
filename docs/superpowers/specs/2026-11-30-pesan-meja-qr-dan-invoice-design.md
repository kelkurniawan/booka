# Pesan dari meja lewat QR, bayar, dan invoice

Tanggal: 30 November 2026. Status: menunggu persetujuan pemilik.

## Tujuan

Restoran pengguna Marky bisa menerima pesanan makan di tempat. Tamu memindai QR di meja, memesan, membayar, lalu memantau pesanannya. Setiap pesanan dan setiap percobaan bayar punya ID yang terlacak. Invoice memakai identitas tiap merchant.

## Sasaran

- Merchant mengatur daftar meja dan menu, lalu mencetak satu QR per meja.
- Dua cara bayar: di kasir, atau lewat halaman pembayaran gateway milik merchant (transfer, QRIS, virtual account, e-wallet, sesuai kanal yang aktif di akunnya).
- Status pembayaran berubah otomatis dari webhook gateway, atau lewat tombol kasir.
- Status pesanan terlihat oleh tamu: Dipesan, Diproses, Siap, Selesai.
- Setiap pesanan lunas punya invoice bernomor dengan identitas merchant.

## Bukan sasaran (versi ini)

- Biaya layanan (service charge), pembulatan tunai, tarif pajak berbeda per item, lebih dari satu pajak, pajak untuk booking jasa, laporan pajak, dan e-Faktur.
- Varian dan tambahan item (level pedas, topping). Pakai kolom catatan.
- Stok angka. Hanya tanda "Habis".
- Pisah tagihan, gabung meja, pindah meja.
- Akun staf atau kasir terpisah. Kasir dan dapur memakai login merchant.
- Refund otomatis, dan cek status ke gateway bila webhook tidak sampai. Kasir bisa menandai lunas manual.
- Invoice untuk booking jasa, invoice langganan Marky ke merchant, PDF buatan server, kirim invoice lewat email atau WhatsApp.
- Pixel iklan dan analitik penjualan makanan.

Anti-sasaran: reservasi meja yang ada tidak boleh berubah perilakunya. Uang tidak pernah ditahan Marky.

## Pendekatan

| | Isi | Hasil |
| --- | --- | --- |
| A | Pesanan menumpang di `bookings` | Ditolak. `bookings` berbasis jam, punya constraint bentrok, kuota, dan cron pembatalan. |
| B | Tabel sendiri untuk menu, pesanan, dan pembayaran pesanan | **Dipilih pemilik** (30 November 2026), dengan dua cara bayar. |

Untuk bayar online dipakai **halaman bayar milik gateway** (Midtrans Snap, Xendit Invoice). Alternatifnya membuat pilihan kanal sendiri di Marky, yang butuh satu integrasi per kanal.

## Aktivasi

Halaman baru `/dashboard/pesanan-meja` dengan tab Pesanan, Menu, Meja dan QR, Pengaturan. Muncul di navigasi bila kategori usaha restoran, atau fitur sudah dinyalakan.

Pengaturan: `ordering_enabled`, `order_pay_cashier`, `order_pay_online`. Bila fitur menyala, minimal satu cara bayar aktif. Bayar online hanya bisa dinyalakan bila ada koneksi gateway `ACTIVE`.

Pesanan tidak dibatasi jam buka. Merchant mematikan `ordering_enabled` untuk menutup pesanan. Pesanan yang sudah masuk tetap bisa diproses dan dibayar.

Paket: Pro dan Studio (keputusan pembuat spek). Selama `EARLY_ACCESS_FREE` semua merchant mendapatkannya. Pesanan meja tidak memakan kuota transaksi booking.

## Pajak

Pengaturan di tab Pengaturan, bawaan **mati**:

- `order_tax_enabled`: "Usaha saya memungut pajak".
- Nama pajak: 1 sampai 20 karakter, bawaan `PB1`, bisa diganti (mis. `PPN`).
- Tarif: di atas 0 sampai 100 persen, maksimal dua desimal. Tidak ada tarif bawaan; merchant wajib mengisinya saat menyalakan pajak. Marky tidak menentukan tarif yang berlaku.
- Cara harga: "Ditambahkan di atas harga menu" (bawaan) atau "Harga menu sudah termasuk pajak".

Hitungan dilakukan database, dari jumlah seluruh item, dibulatkan sekali ke rupiah terdekat (setengah ke atas):

| Cara | Pajak | Total yang dibayar |
| --- | --- | --- |
| Ditambahkan | `round(subtotal × tarif / 100)` | `subtotal + pajak` |
| Sudah termasuk | `subtotal − round(subtotal × 100 / (100 + tarif))` | `subtotal` |

Contoh tarif 10 persen: menu Rp85.000 yang ditambahkan menjadi pajak Rp8.500 dan total Rp93.500. Yang sudah termasuk menjadi pajak Rp7.727 dan total Rp85.000.

Keranjang tamu menampilkan angka yang sama sebelum pesanan dikirim. Karena itu rumusnya punya dua sumber (SQL dan TypeScript) yang wajib identik, diuji dengan tabel kasus yang sama, seperti `court_price`.

Nama, tarif, cara, dan nilai pajak disalin ke pesanan saat dibuat. Mengubah pengaturan tidak mengubah pesanan atau invoice lama. Kalau pengaturan berubah setelah tamu membuka keranjang sehingga totalnya berbeda, pesanan ditolak dan tamu diminta memeriksa total baru.

Bila pajak aktif, keranjang, halaman status, kartu papan pesanan, dan invoice menampilkan baris pajak. Untuk harga yang sudah termasuk, barisnya ditulis "Termasuk PB1 10%: Rp7.727". Bila pajak mati, tidak ada baris pajak sama sekali. Nominal yang ditagih gateway atau kasir adalah total.

## Meja dan QR

- Meja memakai `dining_tables` dari denah, tidak bergantung pada `table_mode`.
- "Buat N meja sekaligus" membuat meja bernomor di area "Utama", ditata otomatis di grid denah. Batas grid kira-kira 56 meja per area; sisanya masuk area berikutnya.
- Setiap meja punya `qr_token` acak, tidak bisa dibaca `anon`. Tombol "Ganti QR" mematikan QR lama. Meja bisa dinonaktifkan untuk pesanan.
- Halaman cetak berisi QR dan nama meja, dicetak lewat browser.
- Meja baru dari fitur ini tidak boleh otomatis bisa direservasi online (`bookable_online = false`).
- Menghapus meja tidak menghapus pesanannya; nama meja disalin ke pesanan.

## Menu

Kategori dan item: nama, deskripsi, harga (rupiah bulat), foto opsional, tanda Habis, urutan. Item yang dihapus tetap terbaca di pesanan lama karena nama dan harga disalin.

## Alur tamu

1. `/meja/[qrToken]`: nama restoran, nama meja, menu bertema merchant, keranjang.
2. Kirim pesanan: nama tamu (wajib), catatan, cara bayar (hanya yang aktif).
3. `/meja/status/[orderToken]`: kode pesanan, status, rincian, status bayar. Diperbarui berkala.

```
Meja 4 · Pesanan #A012
● Dipesan  ○ Diproses  ○ Siap
Belum dibayar · Rp85.000
[ Bayar sekarang ]  atau bayar di kasir
```

## Status

Dua sumbu terpisah.

**Pesanan:** `PLACED` (Dipesan) → `PREPARING` (Diproses) → `READY` (Siap) → `COMPLETED` (Selesai). `CANCELLED` bisa dari ketiga status pertama.

**Bayar:** `UNPAID` → `PAID`.

Aturan:

- Bayar di kasir: pesanan langsung tampil di papan. Staf menekan "Proses". Pelunasan boleh kapan saja.
- Bayar online: pesanan tampil di bagian "Menunggu pembayaran" dan tombol "Proses" baru aktif setelah lunas. Belum lunas dalam 30 menit: dibatalkan. Kedaluwarsa dihitung saat data dibaca dan ditulis, bukan hanya oleh cron harian. Link gateway diberi umur yang sama.
- Selama belum lunas, tamu boleh pindah dari online ke kasir. Pesanan yang pindah tidak lagi kedaluwarsa. Pesanan kasir yang belum lunas boleh dibayar online.
- `COMPLETED` hanya bila sudah `PAID`.
- Tamu boleh membatalkan hanya saat `PLACED` dan `UNPAID`. Staf boleh sampai sebelum `COMPLETED`. Membatalkan pesanan lunas menampilkan peringatan "Kembalikan uang secara manual".
- Transisi ditegakkan di database. Status tidak bisa mundur.

## Pembayaran dan pelacakan ID

Tabel `order_payments`: satu baris per percobaan bayar. Isinya pesanan, merchant, sumber (`GATEWAY` atau `CASHIER`), provider, `reference` unik (ID yang dikirim ke gateway), ID transaksi gateway, nominal, status (`PENDING`, `PAID`, `EXPIRED`, `DUPLICATE`), URL bayar, kanal yang dipakai (mis. VA BCA, QRIS, tunai), waktu lunas.

- `reference` berbentuk `ord_<id pesanan tanpa tanda hubung>_<nomor percobaan>`. Awalan `ord_` dipakai webhook untuk membedakan dari booking.
- **Satu jalur pelunasan:** satu fungsi database dipakai webhook dan tombol kasir. Fungsi ini atomik: menandai baris pembayaran, menandai pesanan `PAID`, dan menerbitkan invoice. Aman dipanggil dua kali.
- Kasir menekan "Tandai lunas" lalu memilih Tunai, Kartu, QRIS kasir, Transfer, atau Lainnya.
- Webhook wajib lolos signature atau callback token milik merchant itu, dan nominalnya harus sama dengan baris pembayaran.
- Uang masuk untuk pesanan yang sudah lunas atau sudah batal: dicatat `DUPLICATE` dan ditandai di papan sebagai "Perlu pengembalian dana". Status pesanan tidak berubah.
- Adapter gateway mendapat operasi baru "buat halaman bayar". Alur QRIS booking tidak diubah.
- Xendit mengharuskan merchant mengisi URL webhook invoice di dashboard Xendit. Halaman Pembayaran menambah instruksinya. Midtrans dikirimi URL webhook per transaksi bila API-nya mendukung; bila tidak, halaman Pembayaran menyuruh merchant mengisinya.
- **Wajib dicek ke dokumentasi resmi sebelum menulis adapter:** bentuk request dan respons Snap dan Xendit Invoice, bentuk webhook, nama status, pengaturan kedaluwarsa, batas panjang order ID, dan header override notifikasi. Riset awal belum mengonfirmasi semuanya, termasuk apakah Xendit Invoice masih disarankan untuk akun baru.

## Invoice

Terbit otomatis saat lunas. Nomor: `{AWALAN}-{YYYYMM}-{urutan 4 digit}`, urutan per merchant per bulan (waktu Jakarta), diambil di bawah kunci sehingga tidak ganda.

Personalisasi per merchant (bagian "Invoice" di Pengaturan): logo (memakai logo halaman, bisa disembunyikan), nama usaha di invoice, alamat, telepon atau email, NPWP (opsional), catatan kaki, awalan nomor (2 sampai 8 huruf atau angka, bawaan `INV`).

Identitas disalin ke invoice saat terbit. Mengubah pengaturan tidak mengubah invoice lama.

Isi: identitas merchant, nomor, tanggal, kode pesanan, ID pembayaran, meja, nama tamu, daftar item, subtotal, baris pajak (bila ada), total, cara dan kanal bayar. Halaman `/meja/status/[orderToken]/invoice` dan versi dashboard, dengan gaya cetak. "Simpan PDF" memakai dialog cetak browser. Dashboard punya daftar invoice dengan pencarian nomor atau ID pembayaran.

## Papan pesanan

Kolom Baru, Diproses, Siap, diperbarui tiap beberapa detik, dengan bunyi saat pesanan baru (diaktifkan lewat tombol, karena aturan browser). Tiap kartu: meja, kode, item, catatan, lencana lunas atau belum, tombol aksi berikutnya, "Tandai lunas", "Batalkan". Pesanan selesai dan batal ada di riwayat. Realtime sungguhan belum dibutuhkan.

## Keamanan

- Tabel baru: `REVOKE ALL` dari `anon` dan `authenticated`, RLS aktif, grant per kolom. `anon` tidak membaca pesanan, pembayaran, atau invoice. Halaman tamu dilayani server dengan token, selalu difilter `merchant_id`.
- Harga, pajak, dan total dihitung database dari menu, bukan dari kiriman klien.
- Pengiriman idempoten lewat kunci dari klien.
- Batas: 5 pesanan belum lunas per meja, 30 baris per pesanan, jumlah 1 sampai 50 per baris, batas laju per IP.
- Foto QR bisa dipakai dari luar restoran. Pelindungnya: batas di atas, staf harus menekan "Proses", dan "Ganti QR".
- Halaman `/meja/*` tidak memuat pixel, tidak diindeks, dan tokennya disensor sebelum ke Sentry.
- Pesanan, pembayaran, dan invoice ikut dalam unduh data dan terhapus saat hapus akun.

## Batasan teknis

- `meja` masuk `ROUTES` dan `reserved_usernames`. Sebelum migration produksi, pastikan belum ada merchant ber-username `meja`.
- Migration baru, tidak mengedit yang lama. Diterapkan ke produksi sebelum deploy.
- `src/types/database.ts` diperbarui. Kasus uji baru di `99_verify.sql`.
- Setiap error baru punya kode stabil, pesan Indonesia, tes positif dan negatif, dan tercatat di `docs/ERROR-CODES.md`.
- Teks panduan di `src/lib/guide/content.ts` ikut diperbarui.
- Belum ada papan Claude Design untuk layar ini. Dashboard mengikuti `DESIGN.md`, halaman tamu mengikuti tema merchant.

## Urutan pengerjaan

Setiap tahap bisa diuji sendiri.

1. Menu, meja massal, QR, pengaturan.
2. Pesan dari tamu, papan pesanan, status, bayar di kasir.
3. Invoice dan personalisasinya.
4. Bayar online: adapter, webhook, kedaluwarsa. Diuji dengan kunci sandbox.

## Diserahkan ke pembangun

Nama kolom, bentuk RPC, format kode pesanan, selang waktu pembaruan, nomor kode error, dan susunan komponen.
