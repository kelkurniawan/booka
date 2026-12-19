# Cadangan basis data

Produksi tetap di Supabase. Setiap malam (02:17 WIB) GitHub Actions di repo **privat** mengambil
`pg_dump`, mengenkripsinya, memulihkannya ke Postgres kosong sebagai uji, lalu menyimpannya 30 hari.
Skripnya di `ops/backup/`. Run yang gagal dikirim GitHub lewat email.

Repo `booka` publik, jadi cadangan tidak pernah boleh dijalankan atau disimpan di sini.

## Memasang

1. Buat repo privat, lalu salin isi `ops/backup/` (termasuk `.github`) ke sana.
2. Ambil alamat basis data: Supabase → Connect → **Session pooler**. Jangan Direct connection:
   alamatnya IPv6 saja, dan server GitHub hanya IPv4.
3. Isi dua secret. Perintah ini menanyakan nilainya, jadi tidak tercatat di riwayat terminal:

   ```bash
   gh secret set DB_URL --repo <akun>/<repo-privat>
   gh secret set BACKUP_PASSPHRASE --repo <akun>/<repo-privat>
   ```

4. Simpan `BACKUP_PASSPHRASE` dan `TOKEN_ENCRYPTION_KEY` di pengelola kata sandi. Tanpa yang pertama,
   cadangan tidak bisa dibuka. Tanpa yang kedua, kunci payment gateway merchant di dalamnya tidak
   bisa dibaca dan setiap merchant harus menyambungkan ulang.
5. Jalankan sekali lewat tab Actions → Cadangan basis data → Run workflow. Harus muncul baris `OK`.
6. Tambahkan GitHub (cadangan terenkripsi, 30 hari) ke daftar pemroses di `/privasi`.

## Memulihkan

1. Unduh artifact, lalu buka:

   ```bash
   openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in marky-XXXX.dump.enc -out marky.dump
   ```

2. Buat proyek Supabase baru dan terapkan semua migration.
3. Masukkan datanya saja, `auth` lebih dulu karena tabel lain merujuk ke sana. Langkah ini
   **belum pernah dicoba** di proyek Supabase sungguhan; yang diuji tiap malam adalah pemulihan
   ke Postgres biasa. Coba sekali sebelum benar-benar dibutuhkan.

## Yang tidak ikut

- Isi berkas di Storage (foto, klip). Per 2026-12-19 belum ada satu pun berkas. Tambahkan saat
  merchant mulai mengunggah.
- Pengaturan Supabase Auth (Google, SMTP, redirect URL), env Vercel, dan jadwal `pg_cron`.
  Jadwal `pg_cron` dibuat ulang oleh migration.
