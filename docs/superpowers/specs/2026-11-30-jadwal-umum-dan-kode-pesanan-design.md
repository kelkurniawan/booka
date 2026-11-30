# Jadwal semua usaha, status bayar, kode pesanan, dan invoice booking

Papan sumber (mengikat untuk teks, tata letak, dan keadaan UI): kanvas
"Marky Booking Flow" https://claude.ai/artifact/RSGQtRjX4RQivoVekkfgeo, baris
"Jadwal semua usaha dan kode pesanan": J1 `JadwalUmum.dc.html`, J2
`JadwalHP.dc.html`, K1 `KodeBooking.dc.html`, K2 `PesananKode.dc.html`, K3
`InvoiceBooking.dc.html`, K4 `StrukKasir.dc.html`. Salinan lokal di
`docs/design/booking-flow/`.

## Maksud

Tampilan jadwal kisi baru ada untuk usaha lapangan (`/dashboard/lapangan`).
Pemilik ingin semua jenis usaha bisa memantau booking yang masuk dengan cara
yang sama, dan melihat sekilas booking mana yang sudah lunas, baru DP, atau
belum dibayar sama sekali. Kode booking juga harus mudah ditemukan di
dashboard, di halaman pelanggan, dan di invoice yang bisa diunduh atau dicetak,
termasuk format struk ringkas untuk printer kasir.

## Tujuan

1. Halaman **Jadwal** untuk semua merchant, dengan kolom yang dipilih
   otomatis dari cara usaha membatasi jadwal.
2. Status bayar yang dibedakan jelas di jadwal dan daftar booking: **Lunas**,
   **DP dibayar**, **Belum bayar**, dan **Permintaan**.
3. Kode booking menonjol di jadwal, daftar booking, panel detail, dan halaman
   pelanggan, bisa dicari dan disalin.
4. **Invoice booking** baru: A4 dengan kode menonjol, struk kasir 80 mm dan
   58 mm yang minimalis, bisa dicetak dan disimpan sebagai PDF, dari dashboard
   dan dari halaman pelanggan.

## Bukan tujuan

- Mengubah alur booking pelanggan, harga, atau cara bayar.
- Format kode booking baru: tetap `BK-` + 6 karakter heksa pertama id
  (`bookingCode()` di `src/lib/booking/customer-manage.ts`).
- Mengubah invoice pesanan meja yang sudah ada, selain ikut mendapat format
  struk kasir.
- Kirim invoice otomatis lewat email atau WhatsApp.
- Pembaruan realtime. Jadwal dimuat ulang saat navigasi, seperti jadwal
  lapangan sekarang.

## Larangan

- Status bayar tidak boleh dibedakan dengan warna saja. Setiap keadaan punya
  bentuk blok dan teks sendiri (DESIGN.md).
- "Bayar di tempat" yang belum dibayar tidak boleh tampil sama dengan Lunas.
  Ini kesalahan legenda papan L3 lama yang diperbaiki di sini.
- Invoice tidak pernah menampilkan data booking merchant lain. Token
  `/pesanan/[token]` tetap satu-satunya kunci akses pelanggan.
- Halaman invoice pelanggan tidak memuat pixel iklan (sama seperti
  `/pesanan`).

## Pendekatan yang ditimbang

1. **Kolom otomatis dari pembatas jadwal (dipilih).** Lapangan, lalu meja,
   lalu staf, lalu satu kolom dengan tampilan minggu. Merchant tidak mengatur
   apa pun dan tampilan cocok dengan cara usahanya bekerja.
2. Kolom selalu per staf. Tidak cocok untuk restoran dan lapangan, dan usaha
   satu orang hanya mendapat satu kolom kosong.
3. Kolom per hari untuk semua. Bentrok antarstaf atau antarmeja tidak
   terlihat.

Pemilik menyetujui pilihan 1.

## Jadwal (`/dashboard/jadwal`)

### Pilihan kolom

Ditentukan server dari data merchant, berurutan:

| Urutan | Syarat | Kolom | Booking masuk kolom lewat |
| --- | --- | --- | --- |
| 1 | Ada layanan sewa aktif (`services.court_unit_minutes` tidak null) dan lapangan aktif | per lapangan | `bookings.court_id` |
| 2 | `merchant_settings.table_mode = 'TABLE'` | per meja | `bookings.table_id` |
| 3 | Lebih dari satu staf aktif | per staf | `bookings.staff_id` |
| 4 | Selain itu | satu kolom per hari | tanggal mulai (waktu Jakarta) |

Booking yang tidak punya nilai untuk kolom terpilih (booking non-sewa di
merchant lapangan, reservasi area di restoran mode meja, atau booking tanpa
staf di salon multi-staf) masuk kolom terakhir **"Lainnya"**, yang hanya
tampil bila ada isinya.

Kalimat di bawah judul menjelaskan pilihan ini, mengikuti J1 ("Kolom per
staf, karena layanan Anda memakai staf.").

### Rentang

- **Hari** (bawaan untuk pilihan 1 sampai 3) dan **Minggu** (bawaan untuk
  pilihan 4, Senin sampai Minggu). Rentang ditaruh di URL: `?view=hari|minggu`
  dan `?date=YYYY-MM-DD`.
- Tampilan Minggu pada pilihan 1 sampai 3 memakai satu kolom per hari, seperti
  pilihan 4. Kolom per sumber daya hanya ada di tampilan Hari.
- Jam baris diambil dari jam buka (`availability`) hari itu. Pada tampilan
  minggu, dari jam buka paling awal dan paling akhir di minggu itu. Tanpa jam
  buka, 08.00 sampai 21.00.

### Blok dan status bayar

Satu fungsi murni menentukan status bayar dari baris booking, dan dipakai di
jadwal, HP, dan daftar booking:

| Status bayar | Syarat | Blok | Label |
| --- | --- | --- | --- |
| Lunas | `PAID` atau `CONFIRMED`, dan tidak ada sisa (`amount_due_on_site = 0` atau `paid_on_site_at` terisi) | hitam penuh, teks putih | "Lunas" |
| DP dibayar | `PAID` dengan sisa yang belum dibayar | setengah terisi, garis 2px | "DP Rp{dibayar}, sisa Rp{sisa}" |
| Belum bayar | `CONFIRMED` dengan sisa yang belum dibayar, atau `PENDING` | putih, garis 2px | "Belum bayar, di tempat" atau "Belum bayar, menunggu QRIS" |
| Permintaan | `REQUESTED` | garis putus-putus | "Permintaan" |
| (tidak digambar) | `CANCELLED`, atau `PENDING` yang sudah kedaluwarsa (`holdsSlot`) | | |

Booking gratis (`CONFIRMED`, kedua jumlah 0) masuk kelompok Lunas dengan label
"Tanpa biaya". Untuk DP yang sisanya kemudian ditandai dibayar, jumlah dibayar
adalah `amount_due_now + amount_due_on_site`. Status `PAID` tidak pernah
berubah menjadi `CONFIRMED`; `markPaidOnSite` hanya mengisi `paid_on_site_at`.
(Keputusan pembangun spek.)

Ini memperluas `blockKind()` di `src/app/dashboard/lapangan/schedule-grid.ts`
(lima jenis tetap, ditambah pengelompokan empat status bayar). Jumlah yang
dibayar dihitung dari `amount_due_now` (status `PAID`) dan
`amount_due_on_site` (bila `paid_on_site_at` terisi).

Setiap blok berisi, dari atas: kode booking (lencana monospace), nama
pelanggan, layanan, jam, dan label status bayar. Label aksesibel memuat
semuanya.

### Ringkasan dan filter

- Di bawah judul: "{n} booking: {a} lunas, {b} DP, {c} belum bayar, {d}
  permintaan".
- Tombol filter (target 44px, `aria-pressed`): Semua, Lunas, DP, Belum bayar,
  Permintaan, masing-masing dengan jumlah. Filter di URL (`?bayar=`). Blok yang
  tidak cocok disembunyikan.
- Kolom cari "Cari kode booking atau nama": menerima `BK-7F3A21`, `7f3a21`,
  atau sebagian nama, tanpa membedakan huruf besar dan kecil. Hasil dibuka di
  panel detail. Bila kode itu ada di tanggal lain, tautan membuka tanggalnya.

### Panel detail

Memakai `BookingDetailPanel` yang sudah ada (pola `?b=` dari halaman Booking),
dengan tambahan di atasnya: kotak kode booking besar dan tombol **Salin**
(berubah jadi "Tersalin"), lalu baris Total, Sudah dibayar, Sisa, dan
Pembayaran. Aksi: Tandai sisa sudah dibayar (bila ada sisa), Unduh invoice,
Buka halaman pelanggan, Ubah jadwal, Batalkan.

### Keadaan

Memuat (skeleton atau `loading.tsx`), gagal (pesan dan "Coba lagi"), kosong
("Belum ada booking di rentang ini" dan tombol Booking manual), dan Lainnya
kosong yang tidak digambar.

### HP (J2)

Di bawah 768px jadwal berubah jadi daftar urut jam, satu kartu per booking
dengan bentuk dan label status bayar yang sama. Di atasnya ada chip kolom
(Semua plus nama staf, meja, atau lapangan). Ringkasan hari memakai kalimat
status bayar. Kartu membuka panel detail.

### Navigasi dan lapangan

- Menu "Jadwal" ditambahkan di grup utama sidebar dan nav bawah HP, untuk
  semua merchant.
- `/dashboard/lapangan` tab Jadwal memakai komponen kisi yang sama
  (pilihan 1). Legendanya ikut dikoreksi ke empat status bayar.
- Panduan halaman (`src/lib/guide/content.ts`) mendapat entri Jadwal, dan
  entri Lapangan diperbarui.

## Kode booking

- **Daftar booking (K1):** kolom pertama "Kode" berisi lencana monospace.
  Pencarian halaman Booking menerima kode, nama, atau nomor WhatsApp. Kolom
  "Status" diganti "Pembayaran" (lencana status bayar dan keterangan, misalnya
  "Sisa Rp450.000 di tempat" atau "Menunggu QRIS, 12 menit lagi"). Filter
  status bayar sama dengan jadwal.
- **Panel detail:** kotak kode besar dan tombol Salin, dengan kalimat "Sama
  dengan kode di halaman pelanggan dan di invoice."
- **Halaman pelanggan `/pesanan/[token]` (K2):** kartu kode di bawah judul,
  memakai warna tema merchant (lewat `resolveTheme()`, bukan nilai tetap), kode
  besar, tombol Salin, dan kalimat "Sebutkan kode ini saat datang atau saat
  menghubungi {merchant}. Kode yang sama ada di invoice Anda." Baris aksi
  ditambah tombol **Invoice**. Bagian Pembayaran menampilkan jumlah dibayar,
  ID pembayaran, dan sisa di tempat.
- Pencarian kode tidak membedakan huruf besar dan kecil, dan menerima kode
  dengan atau tanpa `BK-`.

## Invoice booking

### Kapan ada

- Dokumen bisa dibuka untuk setiap booking yang belum dibatalkan.
- **Sebelum ada pembayaran apa pun**, judulnya "Tagihan", tanpa nomor invoice.
  Gunanya untuk dicetak di kasir saat pelanggan membayar di tempat.
- **Begitu ada pembayaran pertama** (QRIS lunas atau DP lewat webhook, atau
  merchant menandai sisa dibayar), nomor invoice terbit sekali dan tidak
  berubah. Judul menjadi "Invoice", dengan cap **Lunas** atau **DP dibayar**
  sesuai keadaan saat dibuka.
- Satu urutan nomor per merchant per bulan untuk semua invoice: pesanan meja
  dan booking berselang-seling, seperti lazimnya pembukuan. Fungsi penerbitan
  memakai alokator berkunci yang sudah ada tanpa mengubah perilaku invoice
  pesanan meja. (Keputusan pembangun spek.)
- Nomor memakai urutan dan awalan yang sama dengan invoice pesanan meja
  (`invoice_counters`, `merchant_invoice_settings.number_prefix`), format
  `{AWALAN}-{YYYYMM}-{urutan 4 digit}`, diambil di bawah kunci yang sama.
  Identitas penjual disalin ke baris invoice saat terbit, seperti invoice
  pesanan meja.

- Booking yang tidak pernah dibayar dan tidak pernah ditandai dibayar tetap
  "Tagihan" tanpa nomor. Itu disengaja: belum ada pembayaran yang dicatat.
- Booking yang sudah dibayar sebelum fitur ini rilis (belum punya baris
  invoice) mendapat nomor saat invoicenya pertama kali dibuka, lewat fungsi
  penerbitan idempoten yang sama. Tidak ada backfill massal. (Keputusan
  pembangun spek.)
- Booking yang dibatalkan setelah invoicenya terbit tetap bisa membuka
  invoice, dengan label "Dibatalkan" menggantikan cap status. Booking yang
  dibatalkan sebelum ada pembayaran tidak punya dokumen. (Keputusan pembangun
  spek.)
- Pelanggan melihat tombol Invoice sejak booking dibuat. Sebelum dibayar,
  isinya "Tagihan". (Keputusan pembangun spek.)

### Isi

Identitas merchant (logo bila `show_logo`, nama, alamat, kontak, NPWP bila
ada), nomor dan tanggal terbit (atau "Tagihan" dan tanggal dibuat), kode
booking, pelanggan (nama, WhatsApp, email bila ada), jadwal dan staf, meja,
atau lapangan bila ada, rincian (layanan, durasi atau jumlah tamu, voucher),
total, dibayar (cara, waktu), sisa di tempat, ID pembayaran (`bookings.payment_reference`) bila ada (booking tidak
menyimpan ID transaksi gateway, jadi baris itu tidak ada), alamat halaman pesanan, dan catatan kaki merchant.

### Format

| Format | Untuk | Kode booking |
| --- | --- | --- |
| **Invoice A4** (K3) | pelanggan, arsip | kotak besar berbingkai di atas, dengan cap status |
| **Struk kasir 80 mm** (K4) | printer thermal kasir | satu baris biasa "Kode BK-7F3A21" |
| **Struk kasir 58 mm** (K4) | printer thermal kecil | satu baris biasa |

- Struk memakai satu kolom monospace, garis putus-putus, tanpa logo atau
  warna, dan lebar konten mengikuti kertas (`@page` berukuran 80mm atau 58mm,
  margin kecil).
- Pilihan format dan tombol **Cetak** serta **Unduh PDF** ada di bilah atas
  yang tidak ikut tercetak (`@media print`). Unduh PDF memakai dialog cetak
  browser ("Simpan sebagai PDF"), sama seperti invoice pesanan meja. Tidak ada
  pembuat PDF di server.
- Format terakhir yang dipilih merchant diingat di perangkat (localStorage),
  supaya kasir langsung mendapat struk.
- Invoice pesanan meja yang sudah ada mendapat pilihan struk 80 mm dan 58 mm
  yang sama (komponen struk dipakai bersama).

### Rute

- Dashboard: `/dashboard/bookings/[id]/invoice?format=a4|80|58`, hanya untuk
  pemilik booking (`requireMerchant`, filter `merchant_id`).
- Pelanggan: `/pesanan/[token]/invoice?format=...`, diautentikasi token seperti
  `/pesanan/[token]`. Tanpa pixel, `noindex`, `referrer: no-referrer`.

## Data dan keamanan

- Invoice booking disimpan di tabel `invoices` yang sudah ada: tambah kolom
  `booking_id` (nullable), `order_id` jadi nullable, dan constraint tepat satu
  dari keduanya terisi. Booking punya paling banyak satu invoice (unik
  parsial). `payment_id` (FK ke `order_payments`) tetap null untuk invoice
  booking. Migration baru, tanpa mengedit yang lama.
- Penerbitan lewat fungsi database yang dipanggil di jalur pembayaran yang
  sudah ada (webhook PAID booking, `markPaidOnSite`). Fungsi ini idempoten:
  panggilan kedua untuk booking yang sudah punya invoice tidak menerbitkan
  nomor baru.
- `anon` tidak membaca `invoices`. Halaman pelanggan memuat lewat server
  dengan token, selalu difilter `merchant_id` booking itu.
- Invoice booking ikut unduh data dan terhapus saat hapus akun, seperti
  invoice pesanan meja.
- Kasus uji baru di `99_verify.sql`: constraint tepat-satu, unik per booking,
  penerbitan idempoten, nomor tidak ganda di bawah dua panggilan bersamaan,
  dan `anon` tidak bisa membaca.
- Error baru (misalnya booking dibatalkan atau token tidak cocok) mendapat
  kode stabil, pesan Indonesia, dan tes, dicatat di `docs/ERROR-CODES.md`.

## Batasan teknis

- `jadwal` adalah segmen di bawah `/dashboard`, jadi tidak perlu masuk
  `reserved_usernames`. Rute baru masuk `ROUTES`.
- Logika kolom, status bayar, dan rentang dibuat murni (tanpa JSX) dan diuji
  dengan tabel kasus, seperti `schedule-grid.test.ts`.
- Komponen dashboard memakai palet monokrom `DESIGN.md`. Kartu kode di
  `/pesanan` memakai token tema merchant.
- Migration diterapkan ke produksi sebelum deploy. `src/types/database.ts`
  diperbarui.

## Urutan pengerjaan

Setiap tahap bisa diuji dan dirilis sendiri.

1. Status bayar: fungsi murni, legenda dan blok jadwal lapangan diperbaiki,
   kolom Pembayaran dan filter di daftar booking, kode dan pencarian di daftar
   dan panel detail.
2. Halaman Jadwal dengan kolom otomatis, tampilan minggu, HP, menu, dan
   panduan.
3. Kartu kode di `/pesanan/[token]`.
4. Invoice booking: migration, penerbitan, halaman A4, struk kasir 80 dan
   58 mm, tombol di dashboard dan halaman pelanggan, struk untuk invoice
   pesanan meja.

## Diserahkan ke pembangun

Nama komponen dan fungsi, bentuk fungsi penerbitan invoice, cara menyimpan
format terakhir, susunan query jadwal (satu query rentang dengan join
seperlunya), dan nomor kode error.
