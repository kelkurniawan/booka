# Analitik lengkap dengan grafik interaktif "Sunkist"

Tanggal: 2026-12-01. Status: disetujui pemilik (desain di kanvas, tier diputuskan).

Papan Claude Design: https://claude.ai/artifact/S1upmXzo6thKVpuk6vove9 (salinan lokal di
`docs/design/analitik/`: `Main` desktop, `Hp` ponsel, `Kosong` keadaan kosong/memuat/gagal,
`Palet` palet dan aturan grafik). Papan mengikat untuk teks, tata letak, dan keadaan UI.

## Maksud

Merchant Marky (usaha jasa kecil di Indonesia) harus bisa menjawab dua pertanyaan dari satu
halaman, tanpa ekspor ke Excel:

1. **Apakah saya menghasilkan uang, dan dari mana?** Uang masuk, uang yang belum masuk,
   cara pelanggan membayar, layanan dan kanal yang menghasilkan.
2. **Di mana saya kehilangan pelanggan?** Langkah funnel tempat pengunjung berhenti, alasan
   batal, tidak datang, jam dan sumber daya yang kosong.

Pemilik meminta: setiap data yang sudah dicatat aplikasi dan berguna bagi merchant dijadikan
analitik dan tersedia; grafik ringkas, interaktif, menarik ala laporan Power BI dengan palet
hangat bergaya "Sunkist"; informasinya benar.

## Tujuan

- Semua metrik di daftar "Isi halaman" di bawah tampil di `/dashboard/analitik`, desktop dan HP,
  sesuai papan `Main` dan `Hp`.
- Angka dihitung di database oleh satu RPC per bagian (lihat Arsitektur), terlingkup
  `auth.uid()`, tidak lagi dijumlah di TypeScript dengan batas `.limit(20000)` yang memotong diam-diam.
- Definisi uang dan status konsisten dengan `paymentState` (`src/lib/booking/payment-state.ts`)
  sehingga angka di Analitik tidak bertentangan dengan Booking, Jadwal, dan invoice.
- Interaksi: pilihan periode, banding periode sebelumnya, keterangan seri yang bisa
  disembunyikan, klik batang/kotak untuk detail, klik layanan untuk menyaring seluruh halaman.
- Setiap grafik terbaca tanpa warna dan tanpa mouse: ringkasan teks untuk pembaca layar, tabel
  "Lihat sebagai tabel", semua interaksi lewat keyboard.

## Bukan tujuan

- Rentang tanggal bebas (hanya 7 hari, 30 hari, 90 hari, 1 tahun).
- Perbandingan dengan usaha lain, prakiraan, atau rekomendasi AI.
- Pembaruan langsung (realtime). Halaman dirender ulang saat dibuka atau saat filter berubah.
- Mengubah harga paket atau gating tier (lihat "Keputusan pemilik").
- Mendesain ulang Hari ini; `agenda.tsx` yang masih memakai `paymentSummary` tetap di luar cakupan.
- Ekspor PDF.

## Anti-tujuan (gagal walau secara teknis jalan)

- Angka yang berbeda dari layar lain untuk hal yang sama (misalnya uang masuk di Analitik tidak
  cocok dengan total invoice atau daftar Booking pada periode yang sama).
- Data merchant lain ikut terhitung atau bisa dibaca.
- Persentase menyesatkan dari sampel sangat kecil.
- Grafik sebagai satu-satunya cara membaca angka.
- Kerangka dashboard (menu, tombol, teks) ikut berwarna.

## Batasan

- Ikuti `AGENTS.md`: migration baru saja, fungsi baru tertutup default dan di-`GRANT EXECUTE`
  eksplisit ke `authenticated`, `set search_path = ''`, `src/types/database.ts` diperbarui,
  tes `99_verify.sql` bagian berikutnya (terakhir 92), setiap error dipetakan dan tercatat di
  `docs/ERROR-CODES.md` (terakhir BK104), UI dan komentar Indonesia.
- Zona waktu bisnis `Asia/Jakarta` untuk semua pengelompokan hari, minggu (mulai Senin), bulan,
  hari dalam minggu, dan jam.
- Migration diterapkan ke produksi sebelum deploy.
- Produksi hampir tanpa data (5 merchant, 3 booking per 2026-12-01): keadaan kosong dan data
  sedikit adalah jalur utama, bukan pengecualian.

## Pendekatan yang ditimbang

| Pendekatan | Untung | Rugi |
| --- | --- | --- |
| **A. Recharts + agregasi di database (dipilih)** | Interaktif ala BI (tooltip, legend toggle, klik untuk saring) dengan sedikit kode; agregasi di SQL memperbaiki batas 20.000 dan menjaga isolasi tenant | Dependensi baru, sekitar 100 KB hanya di halaman Analitik |
| B. Perluas grafik SVG buatan sendiri | Tanpa dependensi | Setiap jenis grafik ditulis dan diuji sendiri, kira-kira 3 kali kerja, mudah terasa kaku |
| C. ECharts | Paling kaya visual | 300 KB lebih, sulit mengikuti token dan mode gelap, berlebihan untuk kartu ringkas |

Pemilik memilih A.

## Keputusan desain yang sudah diambil pemilik

- Dua pertanyaan di atas sama-sama di bagian atas halaman.
- Warna boleh masuk dashboard. Ruang lingkupnya: **hanya grafik dan penanda seri** memakai palet
  Sunkist; kerangka tetap monokrom. `DESIGN.md` bagian dashboard diperbarui untuk aturan ini.
- Palet (papan `Palet`), urutan seri tetap di semua grafik:

| Token | Terang | Gelap | Peran |
| --- | --- | --- | --- |
| `--chart-1` jeruk | `#F26A1B` | `#FF8A47` | seri utama: QRIS online, uang masuk |
| `--chart-2` kuning madu | `#FFB020` | `#FFC24D` | DP, pelanggan baru |
| `--chart-3` delima | `#D6336C` | `#F06A95` | kehilangan: batal, tidak datang |
| `--chart-4` plum | `#5B2A55` | `#B678AD` | bayar di tempat, pelanggan kembali |
| `--chart-5` pasir | `#FCD9A0` | `#6B4A1D` | isi tipis, skala panas |
| `--chart-6` laut | `#1C7C8C` | `#4FB3C2` | pesanan meja (tambahan, tidak ada di papan) |

  Naik/turun: teks `#0f6b78` untuk kabar baik dan `#b42350` untuk kabar buruk (versi gelap
  menyesuaikan kontras 4,5:1), warna mengikuti baik/buruk bukan arah, selalu ditulis "naik"/"turun".
  Periode sebelumnya: garis putus-putus abu tua, bukan warna palet. Skala panas 5 tingkat:
  `#fdf3e7`, pasir, kuning madu, jeruk, plum (kecerahan turun terus).
- Pendekatan A (Recharts + agregasi SQL).

## Isi halaman dan definisi metrik

Semua uang dalam rupiah bulat. "Periode" = `[dari, sampai)` di Asia/Jakarta, sampai = akhir hari ini.
"Saringan layanan" (`?layanan=<uuid>`) berlaku untuk metrik berbasis booking yang ditandai (L).

**Kartu ringkasan (6), masing-masing dengan sparkline dan perubahan vs periode sebelumnya (L):**

1. **Uang masuk** = uang yang benar-benar diterima dalam periode, menurut waktu terima:
   bagian online `amount_due_now` booking dengan `paid_at` dalam periode, ditambah bagian di
   tempat `amount_due_on_site` dengan `paid_on_site_at` dalam periode, ditambah `orders.total`
   pesanan meja lunas dengan `paid_at` dalam periode (pesanan meja tidak kena saringan layanan).
   Booking yang dibatalkan setelah dibayar tetap terhitung (refund tidak dimodelkan). Catatan
   kartu: "dari N booking lunas".
2. **Belum tertagih** = jumlah `amount_due_on_site` booking `PAID`/`CONFIRMED` yang jadwalnya
   sudah lewat (`start_datetime < now()`), belum `paid_on_site_at`, dan tidak `no_show_at`.
   Catatan: jumlah booking. Kartu tautan ke Booking dengan filter Belum bayar.
3. **Booking terkonfirmasi** = booking yang dibuat (`created_at`) dalam periode dan statusnya
   kini `PAID` atau `CONFIRMED`; catatan "dari N yang dibuat" (semua status, semua sumber).
4. **Tidak datang** = `no_show_at` / (`attended_at` + `no_show_at`) di antara booking yang
   jadwalnya dalam periode; catatan "dari N yang ditandai".
5. **Batal** = booking dibuat dalam periode yang kini `CANCELLED` / semua yang dibuat.
6. **Pelanggan kembali** = bagian booking terkonfirmasi dalam periode yang `customer_whatsapp`-nya
   (dinormalisasi seperti di tempat lain) sudah punya booking `PAID`/`CONFIRMED` lebih awal di
   merchant yang sama.

Ambang sampel: bila penyebut < 10, persentase dan perubahan diganti "Data belum cukup"
(angka mentah tetap tampil).

**Uang**

- **Uang masuk per hari/minggu/bulan** (L): kolom bertumpuk QRIS online (booking
  `payment_mode = 'FULL'` bagian online), DP (`payment_mode = 'DEPOSIT'` bagian online), bayar di
  tempat (semua `paid_on_site_at`), dan pesanan meja (seri keempat, hanya bila merchant punya
  pesanan lunas). Ember: 7 dan 30 hari per hari, 90 hari per minggu, 1 tahun per bulan. Periode
  sebelumnya sebagai garis putus-putus (total per ember, digeser satu periode). Legend menyembunyikan
  seri; klik batang menampilkan angkanya di bawah grafik.
- **Cara pelanggan membayar** (L untuk bagian booking): donut gateway online (booking `paid_at`
  dan `order_payments.source = 'GATEWAY'`) dibanding di tempat per metode: Tunai
  (`paid_on_site_method = 'CASH'`, kanal kasir `TUNAI`), QRIS kasir (`QRIS`, `QRIS_KASIR`),
  Transfer (`TRANSFER`), Kartu dan lainnya (`KARTU`, `LAINNYA`). Di bawahnya: Belum ditagih di
  tempat (sama dengan kartu 2) dan "DP diterima, sisa di tempat" = `amount_due_on_site` booking
  `PAID` deposit yang jadwalnya belum lewat.

**Di mana pelanggan berhenti**

- **Funnel** kunjungan, memilih layanan, isi data diri, booking dibuat, dibayar: data
  `funnel_summary` semua kanal (tidak kena saringan layanan; tampilkan catatan saat saringan aktif).
  Kolom kanan: jumlah yang berhenti dan persennya; langkah terburuk diberi warna delima dan kalimat
  saran.
- **Kenapa booking batal** (L): `cancel_reason` dipetakan ke kategori: tidak bayar tepat waktu
  (`PAYMENT_EXPIRED`, "DP tidak dibayar dalam batas waktu"), dibatalkan pelanggan (`CUSTOMER`,
  "Dibatalkan pelanggan"), dibatalkan merchant (`MERCHANT`, "Dibatalkan oleh merchant"),
  permintaan ditolak ("Permintaan ditolak merchant"), permintaan kedaluwarsa, lainnya. Daftar
  nilai lengkap diambil builder dari semua migration dan route yang menulis `cancel_reason`.
- **Tidak datang per hari** (L): persentase per hari dalam minggu dari booking yang ditandai.

**Kapan dan apa yang laku**

- **Jam ramai** (L): booking yang memegang slot (bukan `CANCELLED`, bukan `PENDING` kedaluwarsa;
  sama dengan `holdsSlot`) per hari dalam minggu dan jam mulai. Rentang jam dari jam buka merchant
  (`availability`), dilebarkan bila ada booking di luar itu (pola `fitHours`). Klik kotak: jumlahnya.
- **Layanan teratas**: 5 teratas menurut uang masuk (definisi kartu 1, bagian booking) plus
  jumlah booking terkonfirmasi; sisanya "Lainnya". Klik baris = saringan layanan.
- **Terisi** (L), judul mengikuti jenis usaha: staf (menit booking yang memegang slot per staf /
  menit jam kerja `staff_availability` dalam periode), lapangan (menit sewa per lapangan / menit
  jam buka), meja (jam-meja terisi / jumlah meja × jam buka) bila `table_mode` bukan `NONE`. Tampil
  hanya bagian yang dipakai merchant; bila lebih dari satu, tab.
- **Pelanggan baru dan kembali** (L): per minggu, 8 minggu terakhir untuk periode ≤ 90 hari,
  per bulan untuk 1 tahun.
- **Seberapa jauh hari memesan** (L): `start_datetime - created_at` dikelompokkan hari yang sama,
  1 sampai 2 hari, 3 sampai 7 hari, lebih dari 7 hari (booking terkonfirmasi).

**Dari mana pelanggan datang**

- **Kanal**: tabel dari `funnel_summary` (kunjungan, booking, dibayar, jadi bayar, uang masuk).
- **Klik tautan di halaman bio**: `funnel_events.kind = 'LINK_CLICK'` per `merchant_link_id`,
  label dari `merchant_links`.
- **Voucher**: per voucher dalam periode: dipakai (booking terkonfirmasi), diskon
  (`discount_amount`), uang masuk dari booking itu, dan berapa pemakai yang pelanggan baru.
- **Pesan dari meja** (hanya bila merchant punya meja dengan pesan aktif atau pesanan): uang
  masuk, jumlah pesanan lunas, rata-rata per pesanan, pajak, 5 menu terlaris menurut `qty`.
- **Pengingat terkirim**: `notification_log` per kanal, `SENT / (SENT + FAILED)`, jumlah gagal
  dengan tautan detail. `SKIPPED` dan `PENDING` tidak dihitung.

**Keadaan** (papan `Kosong`): usaha baru (belum ada booking sama sekali), data sedikit, memuat
(kerangka per kartu), gagal per bagian (bagian lain tetap tampil). Setiap kartu punya kalimat
kosongnya sendiri.

## Arsitektur

- **Data:** satu fungsi SQL per bagian, `security definer`, `set search_path = ''`, membaca
  `(select auth.uid())` sebagai merchant, `revoke ... from public, anon` lalu
  `grant execute ... to authenticated`. Semua parameter baru ber-default null. Usulan pembagian
  (builder boleh menggabungkan bila lebih sederhana, asal tiap bagian bisa gagal sendiri):
  `analytics_overview(p_from, p_to, p_service_id)` (6 kartu, sekarang dan sebelumnya, sparkline),
  `analytics_revenue(p_from, p_to, p_bucket, p_service_id)` (seri bertumpuk, seri sebelumnya, cara
  bayar, belum tertagih, DP tertahan), `analytics_loss(...)` (batal per kategori, tidak datang per
  hari), `analytics_timing(...)` (jam ramai, jarak pesan, baru/kembali), `analytics_resources(...)`
  (terisi staf/lapangan/meja, layanan teratas), `analytics_channels(...)` (klik tautan, voucher),
  `analytics_orders(...)`, `analytics_notifications(...)`. Funnel dan kanal tetap memakai
  `funnel_summary`. Parameter tak valid (sampai ≤ dari, rentang > 400 hari, ember tak dikenal)
  memicu kode baru **BK105** ("Rentang analitik tidak valid"); dipetakan dan dicatat.
- **Indeks:** builder memeriksa rencana query untuk merchant dengan banyak booking dan menambah
  indeks `(merchant_id, paid_at)`, `(merchant_id, paid_on_site_at)`, `(merchant_id, created_at)`
  bila belum ada.
- **Halaman:** Server Component `src/app/dashboard/analitik/page.tsx` membaca `?periode=`,
  `?banding=`, `?layanan=`, memanggil RPC paralel lewat `createClient` (`requireMerchant`),
  setiap bagian dibungkus Suspense dan batas error sendiri. Komponen grafik client di
  `src/components/analytics/*`, Recharts dimuat hanya di halaman ini (`next/dynamic` bila perlu).
  Transformasi murni (format rupiah singkat, ambang sampel, pemetaan kategori, warna naik/turun)
  di `src/lib/analytics/*` dengan tes tabel kasus.
- **Saringan layanan dan periode** lewat URL (bisa dibagikan, tombol kembali bekerja); detail
  klik batang/kotak hanya state client.
- **Unduh CSV:** Route Handler di bawah `/dashboard/analitik` yang memverifikasi sesi sendiri
  (`getUser()`, karena tidak bergantung pada proxy) dan mengekspor tabel agregat yang sama.
- **Token warna:** `--chart-1..6` di `src/app/globals.css` (terang dan gelap) diganti palet
  Sunkist; ditambah token naik/turun. Grafik lama yang memakai `bg-chart-2` ikut berubah atau dihapus.
- **Panduan:** `src/lib/guide/content.ts` bagian `analytics` diperbarui sesuai halaman baru;
  `content.test.ts` hijau.
- **Gating tier:** tetap seperti sekarang (lihat Keputusan pemilik).

## Pengujian

- `99_verify.sql` bagian 93: setiap RPC menolak `anon`; merchant B tidak melihat data merchant A;
  angka tiap metrik pada data uji yang diketahui (uang masuk per sumber, belum tertagih, DP tertahan,
  tidak datang, batal per kategori, kembali, jam ramai di batas hari Jakarta, ember minggu Senin);
  BK105.
- Tes unit untuk `src/lib/analytics/*` dan seam halaman/route CSV (positif dan negatif per error).
- Storybook: setiap grafik dengan data, data sedikit, kosong, dan mode gelap.
- `npm run test:unit`, `npm run check`, `npm run docker:test` FAIL 0.

## Diserahkan ke builder

- Tata letak Recharts persisnya, animasi (hormati `prefers-reduced-motion`), ukuran dan jumlah
  tick sumbu.
- Penggabungan atau pemecahan RPC, asal kontrak keamanan dan kegagalan per bagian terjaga.
- Teks saran di kartu (funnel, batal, tidak datang, terisi) mengikuti papan; harus berdasar data
  nyata merchant, bukan kalimat tetap.

## Keputusan pemilik

- Gating tier (diputuskan 2026-12-01): Analitik tetap khusus Studio. Starter dan Pro tetap melihat
  kartu ajakan upgrade; ringkasan 7 hari di Hari ini tetap untuk semua.

## Keputusan builder check (keputusan penulis spek, boleh dikoreksi pemilik)

1. **Kolom uang masuk di tabel Kanal** dihitung ulang di RPC analitik, bukan diambil dari
   `funnel_summary.revenue`: uang masuk bagian booking (definisi kartu 1) diatribusikan ke kanal
   booking dengan aturan yang sama seperti `funnel_summary` (kanal tautan iklan, lalu
   `utm_source`, lalu `LANGSUNG`). Pesanan meja tidak punya kanal dan tidak masuk tabel ini;
   catatan di bawah tabel menyebutnya. Dengan begitu jumlah kolom ini sama dengan bagian booking
   kartu 1.
2. **Funnel** tetap memakai `funnel_summary` apa adanya. Jumlah yang berhenti dijepit di 0 bila
   langkah berikutnya lebih besar (booking manual atau pembayaran tanpa sesi). Langkah terakhir
   diberi label "Dibayar online"; catatan menjelaskan bahwa bayar di tempat tidak lewat funnel.
3. **Kategori batal**: nilai yang ada di kode (`PAYMENT_EXPIRED`, `CUSTOMER`, `MERCHANT`,
   "DP tidak dibayar dalam batas waktu", "Dibatalkan pelanggan", "Dibatalkan oleh merchant",
   "Permintaan ditolak merchant", dan alasan kedaluwarsa permintaan bila ada) dipetakan ke enam
   kategori; null dan nilai lain masuk "Lainnya". Pemetaan satu sumber di SQL dan dicerminkan
   tabel kasus TS.
4. **Bagian yang tidak kena saringan layanan** (funnel, kanal, klik tautan, voucher, pesan dari
   meja, pengingat) menampilkan catatan kecil "Tidak disaring per layanan" saat saringan aktif.
5. **Nomor WhatsApp** sudah dinormalisasi saat masuk (`whatsappSchema`/`normalizeWhatsapp`),
   jadi pembandingan langsung `customer_whatsapp` cukup.
6. **Pesan dari meja**: uang masuk = `orders.total` pesanan `payment_state` lunas dengan `paid_at`
   dalam periode. Donut cara bayar mengambil bagian pesanan meja dari `order_payments` berstatus
   lunas per `source`/`channel`; bila keduanya berbeda, kartu 1 tetap memakai `orders.total` dan
   builder mencatat selisihnya di tes.
7. **Belum tertagih** memakai `paid_on_site_at` sebagai satu-satunya tanda sisa sudah dibayar;
   builder memastikan tidak ada jalur lain yang melunasi sisa (misalnya `/api/pesanan/[token]/bayar`
   hanya membayar `amount_due_now`) dan menulis temuannya di laporan.
8. **Gating tier** ditegakkan di halaman dan di route CSV (seperti sekarang). RPC tidak memeriksa
   tier karena hanya mengembalikan data milik merchant itu sendiri.
9. **Terisi tanpa jam kerja**: staf tanpa baris `staff_availability` memakai jam buka merchant;
   bila keduanya kosong, bagian itu menampilkan kalimat kosong "Atur jam buka supaya persentase
   terisi bisa dihitung".
