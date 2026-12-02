# Bahasa: pengaturan bahasa merchant dan bahasa situs menurut lokasi

Tanggal: 2026-12-02. Status: rilis 1 (wilayah merchant, empat bahasa) selesai, DECISIONS #50. Rilis 2 (halaman pengunjung, pesan pelanggan, `/api/*`) sudah diimplementasikan, DECISIONS #51.
Riset dasar: `docs/superpowers/research/2026-12-01-i18n.md` (inventaris teks, next-intl, risiko).

## Maksud

Merchant memakai dashboard dalam bahasa yang paling dikuasainya, dan pengunjung dari luar Indonesia
langsung melihat Marky dalam bahasa Inggris. Pemilik: "build it for english, mandarin, japanese, and
indonesia, so for the language settings" dan "when loaded outside indonesia, please change the site
language to english as a default, but on indonesia loaded indonesia and can be changed to english".

## Tujuan

- **Pengaturan bahasa merchant** di Pengaturan: Indonesia, English, 中文 (Mandarin, aksara
  sederhana), 日本語. Tersimpan di akun (`merchants.locale`), berlaku di semua perangkat untuk
  dashboard, onboarding, panduan, pesan galat, dan notifikasi WhatsApp/email yang diterima merchant.
- **Bahasa situs untuk pengunjung**: dibuka dari Indonesia → Indonesia, bisa diganti ke English;
  dibuka dari luar Indonesia → English sebagai bawaan, bisa diganti ke Indonesia. Berlaku di semua
  halaman yang dilihat pengunjung: landing dan `/untuk/<slug>`, masuk/daftar, halaman booking
  merchant `/[username]`, `/pesanan/[token]` (termasuk invoice A4), `/meja`.
- **Landing tetap ditemukan Google di Indonesia**: landing punya dua alamat, `/` (Indonesia) dan
  `/en` (English), dengan hreflang.
- Notifikasi ke pelanggan memakai bahasa yang dipakai pelanggan saat memesan (Indonesia atau English).

## Bukan tujuan

- Bahasa Rusia, Arab, Jerman, atau tulisan kanan-ke-kiri (pemilik menyederhanakan aturan).
- Menerjemahkan isi yang ditulis merchant (layanan, bio, FAQ, banner, voucher, menu).
- Mandarin dan Jepang untuk halaman pengunjung (hanya Indonesia dan English).
- Konversi mata uang atau zona waktu per merchant: Rupiah dan WIB tetap.
- Terjemahan resmi dokumen hukum `/syarat` dan `/privasi`.

## Anti-tujuan

- Tautan merchant yang sudah dibagikan (bio, iklan, `?t=`, domain sendiri) berubah atau rusak.
- Landing Indonesia hilang dari hasil Google di Indonesia.
- Layar dashboard setengah diterjemahkan (campur bahasa) untuk merchant yang memilih English,
  Mandarin, atau Jepang.
- Terjemahan mengubah arti nominal bayar, status pembayaran, atau ketentuan hukum.

## Pendekatan yang ditimbang (dipilih pemilik: B)

| Pendekatan | Untung | Rugi |
| --- | --- | --- |
| A. next-intl, bahasa dari cookie dan negara, URL tidak berubah | Tautan tetap | Google (merayap dari AS) hanya melihat English; landing Indonesia hilang dari Google Indonesia |
| **B. A plus `/en` khusus landing (dipilih)** | SEO Indonesia tetap, pengunjung asing dapat English | Username `en` harus dicadangkan (di produksi belum dipakai) |
| C. Kamus tanpa pustaka (pola `getDictionary` Next) | Tanpa dependensi | Lemah untuk komponen klien dan ~4.000 teks × 4 bahasa |

## Aturan bahasa

- Kode bahasa: `id`, `en`, `zh` (Mandarin aksara sederhana, `zh-CN`), `ja`. Halaman pengunjung hanya
  `id` dan `en`.
- **Dashboard dan onboarding (login):** `merchants.locale`; bila kosong, aturan pengunjung.
- **Halaman pengunjung, urutan:** pilihan eksplisit pengunjung (cookie `NEXT_LOCALE`, diisi tombol
  ganti bahasa) → awalan `/en` pada landing → negara dari header Vercel `x-vercel-ip-country`
  (`ID` → `id`, negara lain → `en`) → `Accept-Language` bila header negara tidak ada (pengembangan
  lokal) → `id`.
- Merchant yang memilih Mandarin tidak mengubah bahasa halaman booking untuk pelanggannya: halaman
  pengunjung selalu mengikuti pengunjung.
- **Landing `/`**: pengunjung tanpa cookie dari luar Indonesia diarahkan (302) ke `/en`, kecuali
  perayap mesin pencari (User-Agent bot dikenal) yang selalu mendapat `/` agar versi Indonesia tetap
  terindeks; hreflang `id`, `en`, dan `x-default` (`/en`) di kedua versi, sitemap memuat keduanya.
- Pengganti bahasa (Indonesia / English) di header landing, halaman auth, dan halaman booking
  merchant; di dashboard lewat Pengaturan. Merchant baru mendapat `merchants.locale` dari bahasa
  yang sedang dipakai saat mendaftar.

## Format

- Nama hari dan bulan mengikuti bahasa; zona waktu tetap Asia/Jakarta dan label "WIB" tetap.
- Uang tetap gaya Rupiah yang sama di semua bahasa (`Rp150.000`), sama dengan yang tampil di
  gateway dan QR. (Keputusan penulis.)
- `<html lang>` mengikuti bahasa; dashboard Mandarin dan Jepang memakai fallback font sistem CJK.

## Teks dan terjemahan

- Pustaka next-intl 4.x; katalog per bahasa dan per bagian (misalnya `messages/<locale>/<area>.json`).
- Tes kesetaraan kunci: setiap kunci ada di semua bahasa yang wajib untuk bagian itu (`id`/`en`
  untuk bagian pengunjung; `id`/`en`/`zh`/`ja` untuk dashboard, onboarding, panduan, galat merchant,
  notifikasi merchant). Tidak ada fallback diam-diam ke bahasa lain.
- Pesan galat: tetap dipetakan dari kode stabil (`docs/ERROR-CODES.md`); pesan dipilih per bahasa
  permintaan. Pesan zod ikut diterjemahkan. Panduan `src/lib/guide/content.ts` ikut diterjemahkan.
- Terjemahan English, Mandarin, Jepang dibuat dengan AI lalu ditandai untuk ditinjau penutur asli;
  glosarium istilah (DP, QRIS, booking, merchant, invoice, Rupiah) dipakai konsisten.
- Halaman hukum: tetap teks Indonesia; dalam English ada catatan di atas bahwa dokumen berbahasa
  Indonesia dan versi Indonesia yang berlaku. (Keputusan penulis.)

## Data

- `merchants.locale text null` CHECK `in ('id','en','zh','ja')`, ditulis merchant sendiri (grant
  UPDATE per kolom).
- `bookings.locale text null` dan `orders.locale text null` CHECK `in ('id','en')`, diisi saat
  pesanan dibuat dari bahasa halaman pengunjung (parameter RPC baru ber-default null).
- Username `en` dicadangkan di `ROUTES` dan `reserved_usernames`.

## Urutan rilis (keputusan penulis, boleh diubah pemilik)

1. Fondasi (next-intl, aturan bahasa, format, katalog, tes kesetaraan) plus pengaturan bahasa merchant
   dan dashboard, onboarding, panduan, galat, notifikasi merchant dalam 4 bahasa.
2. Halaman pengunjung dalam Indonesia dan English: landing dengan `/en`, auth, halaman booking
   merchant, `/pesanan`, `/meja`, invoice A4, notifikasi pelanggan.

## Pengujian

- Unit: fungsi murni penentu bahasa (setiap urutan aturan, bot, `/en`, cookie menang), format tanggal
  per bahasa, tes kesetaraan kunci katalog, pesan galat per kode per bahasa.
- `99_verify.sql`: CHECK dan grant `merchants.locale`, CHECK `bookings.locale`/`orders.locale`,
  `en` tercadang.
- Pemeriksaan manual sebelum rilis: dashboard tiap bahasa tanpa teks Indonesia tersisa di halaman
  utama, landing `/` dan `/en`, halaman booking dari IP luar negeri.

## Diserahkan ke builder

- Struktur katalog dan pembagian bagian, nama kunci, cara mengekstrak teks halaman demi halaman.
- Daftar User-Agent bot, cara memasang hreflang dan sitemap.
- Tumpukan fallback font CJK.

## Keputusan builder check (keputusan penulis, boleh dikoreksi pemilik)

1. **Perayap dan pratinjau tautan**: User-Agent bot dikenal (mesin pencari dan pratinjau WhatsApp,
   Telegram, Facebook, X) selalu mendapat `id` di semua halaman tanpa awalan; `/en` tetap English.
   Manusia mengikuti aturan negara. Halaman merchant tetap di sitemap tanpa versi `/en`.
2. **Grup landing utuh** mendapat versi English di bawah `/en`: `/en`, `/en/untuk/<slug>`, berikut
   teks `industries.ts`, OG, JSON-LD, dan sitemap English. Dibuat sebagai segmen `app/(marketing)/en/...`,
   bukan pembungkus `[locale]`, supaya rute lain tidak bergeser. `en` dicadangkan (produksi: belum
   dipakai merchant mana pun, dicek 2026-12-02).
3. **Domain sendiri** (produksi: belum ada yang memakai): halaman merchant di domain sendiri
   mengikuti aturan pengunjung yang sama, cookie bahasa per host, pengganti bahasa tampil juga di
   sana. `/en` tidak ada di domain sendiri (landing tidak dilayani di sana).
4. **Bahasa di `/api/*`** (di luar matcher proxy): pesan galat memakai cookie `NEXT_LOCALE`, lalu
   `Accept-Language`, lalu `id`. `bookings.locale` dan `orders.locale` diisi dari parameter eksplisit
   halaman pemesan (divalidasi `id`/`en`), bukan ditebak server. Webhook dan cron membaca kolom itu.
5. **Pengalihan `/` → `/en`** memakai 302 dengan `Cache-Control: private, no-store` dan
   `Vary: Cookie, Accept-Language`, dan tetap membawa header keamanan (CSP) dari proxy.
6. **Wilayah bahasa**: masuk, daftar, lupa dan atur ulang kata sandi = halaman pengunjung (`id`/`en`);
   onboarding dan dashboard = bahasa merchant (4 bahasa). `<html lang>` dan `openGraph.locale` di root
   layout mengikuti bahasa permintaan.
7. **Merchant yang sudah ada** di-backfill `merchants.locale = 'id'` (mereka memakai Indonesia selama
   ini; tanpa ini merchant yang sedang di luar negeri tiba-tiba mendapat English). Merchant baru:
   bahasa pengunjung saat mendaftar.
8. **Notifikasi**: pesan ke merchant mengikuti `merchants.locale`. Pesan ke pelanggan (dibuat,
   lunas, pengingat H-1 dan pagi hari) mengikuti `bookings.locale`/`orders.locale`; sampai rilis 2 semua
   pesan pelanggan tetap Indonesia.
9. **Rilis terjemahan AI**: keempat bahasa dirilis bersama begitu katalog dashboard lengkap (tes
   kesetaraan lulus), tanpa menunggu tinjauan penutur asli; tiap katalog diperiksa ulang oleh AI kedua
   untuk istilah uang dan status pembayaran. Tinjauan penutur asli dicatat sebagai tindak lanjut.
10. **Pesan galat**: `docs/ERROR-CODES.md` tetap daftar resmi kode dan pesan Indonesia; pesan per bahasa
    ada di katalog, dan tes memastikan setiap kode yang dipetakan punya pesan di setiap bahasa yang
    wajib untuk bagiannya.
