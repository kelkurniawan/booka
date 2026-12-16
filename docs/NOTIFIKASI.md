# Notifikasi: email dan WhatsApp

Marky mengirim beberapa jenis pesan:

| Kapan | Ke siapa | Kanal | Paket |
| --- | --- | --- | --- |
| DP dibayar | Merchant | Email + WhatsApp | Semua |
| DP dibayar | Pelanggan | WhatsApp | Semua |
| Pelanggan ubah jadwal atau batal | Merchant | Email + WhatsApp | Semua |
| H-1, sekitar 08:00 WIB | Pelanggan | WhatsApp, email, notifikasi HP | Pro, Studio |
| Pagi hari jadwal, sekitar 08:00 WIB | Pelanggan | WhatsApp, email, notifikasi HP | Pro, Studio |

Bahasa pesan: pesan ke merchant mengikuti `merchants.locale` (kosong: Indonesia);
pesan ke pelanggan (email, WhatsApp, web push, pengingat H-1 dan pagi hari H)
mengikuti `bookings.locale` yang diisi saat booking dibuat (kosong: Indonesia),
bahasa yang dipilih pelanggan di halaman booking (DECISIONS #51).

Semua kanal **opsional**. Kanal tanpa konfigurasi dilewati dan tercatat
`SKIPPED` di tabel `notification_log` — webhook pembayaran tidak pernah gagal
gara-gara notifikasi. Riwayat pengiriman per booking terlihat di dialog
detail booking di dashboard.

Setiap pesan dikirim paling banyak sekali: unique `(booking_id, kind,
channel)` di `notification_log` menjaganya walau gateway me-retry webhook atau
cron terpanggil ulang.

## Email (Resend, gratis)

1. Daftar di resend.com. Paket gratisnya cukup untuk tahap awal.
2. **Domains → Add domain**, lalu pasang record DNS yang diminta. Tanpa domain
   terverifikasi, Resend hanya mengizinkan kirim ke email pemilik akun.
3. **API Keys → Create** dengan izin *Sending access*.
4. Isi di Vercel (Project → Settings → Environment Variables):

   ```
   RESEND_API_KEY=re_...
   EMAIL_FROM=Marky <notifikasi@domainanda.id>
   ```

### Sekalian: SMTP Supabase

SMTP bawaan Supabase hanya untuk uji coba dan dibatasi beberapa email per jam
— pendaftaran, reset password, dan Magic Link akan macet begitu ramai.
Pakai kunci Resend yang sama:

**Supabase → Authentication → Emails → SMTP Settings → Enable custom SMTP**

| Isian | Nilai |
| --- | --- |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | API key Resend |
| Sender email | alamat di domain terverifikasi |
| Sender name | `Marky` |

Setelah itu naikkan **Rate Limits → emails per hour** sesuai kebutuhan.

## WhatsApp (WAHA self-host, gratis)

Tanpa env `WHATSAPP_PROVIDER` (dan `WHATSAPP_API_KEY`), kanal WhatsApp tampil "Segera hadir" di Pengaturan merchant dan disembunyikan dari pelanggan; dispatch mencatat SKIPPED. Setel env itu di Vercel lalu deploy ulang, kanal otomatis aktif tanpa perubahan kode (`isWhatsappConfigured` di `src/lib/notify/whatsapp.ts`).

WAHA adalah gateway WhatsApp open-source. Ia **bukan API resmi** WhatsApp:
nomor pengirim bisa diblokir kalau dianggap spam. Karena itu:

- Pakai **nomor khusus Marky**, jangan nomor pribadi.
- Marky hanya mengirim pesan transaksional ke orang yang baru saja memesan,
  dengan jeda antarpesan. Jangan pakai nomor ini untuk siaran promosi.
- Kalau nanti sudah ada pemasukan, pindah ke penyedia resmi cukup dengan
  mengganti env (lihat "Ganti penyedia").

### 1. Server

Gateway harus menyala 24 jam dan memegang sesi WhatsApp — tidak bisa di
Vercel. Pilihan gratis: **Oracle Cloud Always Free** (VM ARM Ampere). VPS
murah mana pun juga bisa. Pasang Docker di sana.

### 2. Jalankan WAHA

Salin folder `deploy/whatsapp-gateway/` ke VPS, lalu:

```bash
cp .env.example .env   # isi WAHA_API_KEY (openssl rand -hex 24), kata sandi, token tunnel
docker compose up -d
```

### 3. HTTPS tanpa membuka port: Cloudflare Tunnel (gratis)

Vercel memanggil gateway lewat internet, dan API key ikut dalam header —
jadi wajib HTTPS. `cloudflared` sudah ada di `compose.yaml`, jadi cukup:

1. Di Cloudflare Zero Trust: **Networks → Tunnels → Create a tunnel**, tipe
   **Cloudflared**. Salin token tunnel-nya.
2. Tambahkan **public hostname**: `wa.domainanda.id` → service
   `http://waha:3000`.
3. Tempel token ke `CLOUDFLARE_TUNNEL_TOKEN` di `.env`, lalu
   `docker compose up -d`.

Port 3000 tidak pernah dibuka: tidak dipublikasikan ke host, hanya
`cloudflared` yang menjangkau WAHA lewat jaringan compose. Kalau kata sandi
dashboard terasa kurang, lindungi `wa.domainanda.id/dashboard` dengan
Cloudflare Access (gratis sampai 50 pengguna).

### 4. Hubungkan nomor

Buka `https://wa.domainanda.id/dashboard`, login dengan kredensial dashboard
dari `.env`, start sesi `default`, lalu scan QR dari WhatsApp di HP nomor
Marky (**Perangkat tertaut → Tautkan perangkat**).

### 5. Isi env di Vercel

```
WHATSAPP_PROVIDER=waha
WHATSAPP_API_URL=https://wa.domainanda.id
WHATSAPP_API_KEY=<nilai WAHA_API_KEY>
WHATSAPP_SESSION=default
```

Redeploy agar env baru terbaca.

### Ganti penyedia

| Penyedia | `WHATSAPP_PROVIDER` | `WHATSAPP_API_URL` | `WHATSAPP_API_KEY` | `WHATSAPP_SESSION` |
| --- | --- | --- | --- | --- |
| WAHA (self-host) | `waha` | URL gateway | `WAHA_API_KEY` | nama sesi |
| Evolution API (self-host) | `evolution` | URL gateway | `AUTHENTICATION_API_KEY` | nama instance |
| Fonnte (berbayar) | `fonnte` | — | token perangkat | — |

Adapternya ada di `src/lib/notify/whatsapp.ts`. Menambah penyedia lain (mis.
WhatsApp Cloud API resmi) cukup menambah satu cabang di sana.

## Pengingat pelanggan (H-1 dan pagi hari jadwal)

Cron `/api/cron/reminders` jalan sekali sehari pukul 01:00 UTC (08:00 WIB),
batas cron paket Vercel Hobby. Satu jalan mencakup dua offset:

- **H-1**: semua booking PAID/CONFIRMED yang jadwalnya besok (hari kalender WIB).
- **Pagi hari jadwal**: booking PAID/CONFIRMED hari ini, mulai 30 menit dari
  saat cron jalan sampai akhir hari WIB. Jadwal sebelum itu tidak diingatkan.

Tidak ada kirim ganda: jendela keduanya tidak tumpang tindih dan tiap offset
punya jenis sendiri di `notification_log` (`REMINDER_CUSTOMER` dan
`REMINDER_CUSTOMER_SAME_DAY`). Khusus merchant Pro dan Studio. Offset dan kanal
diatur merchant di Pengaturan, lalu bisa ditimpa pelanggan per booking
(WhatsApp, email, notifikasi HP). Butuh `CRON_SECRET` yang sama dengan cron
pembatalan. Setiap jalan juga memangkas langganan push yang sudah kedaluwarsa.

Uji manual:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://domainanda.id/api/cron/reminders
```

Respons: `{ candidates, pruned }`. Memanggilnya lagi tidak mengirim ulang.

## Notifikasi HP (web push)

Pelanggan bisa mengaktifkan notifikasi di halaman pesanannya; pengingat lalu
masuk ke HP tanpa nomor WhatsApp atau email.

1. Buat kunci VAPID: `npx web-push generate-vapid-keys`.
2. Isi tiga env di Vercel:

   ```
   NEXT_PUBLIC_VAPID_PUBLIC_KEY=<public key>
   VAPID_PRIVATE_KEY=<private key>
   VAPID_SUBJECT=mailto:notifikasi@domainanda.id
   ```

   Tanpa ketiganya, kanal ini tercatat `SKIPPED` ("Notifikasi HP belum
   dikonfigurasi").
3. Redeploy.

Catatan:

- **iPhone**: web push hanya jalan bila situs sudah ditambahkan ke Layar Utama
  (Bagikan, lalu Tambah ke Layar Utama), iOS 16.4 ke atas.
- Langganan disimpan **terenkripsi** dengan `TOKEN_ENCRYPTION_KEY`, terikat ke
  booking dan merchant-nya. Mengganti kunci itu membuat langganan lama tidak
  terbaca; langganan seperti itu dihapus otomatis saat cron berikutnya.
- Langganan yang ditolak layanan push (404/410) juga dihapus.

## Uji kirim

Kirim satu email dan satu WhatsApp percobaan memakai adapter yang sama dengan
produksi, untuk memastikan konfigurasi penyedia benar.

```bash
# File terpisah supaya .env.local untuk pengembangan tidak tertimpa.
vercel env pull .env.smoke.local --environment=production
npx tsx --env-file=.env.smoke.local scripts/notify-smoke.mts --email <alamat Anda> --wa <+62...>
rm .env.smoke.local
```

Tanpa env produksi, `npm run notify:smoke -- --email ... --wa ...` membaca
`.env.local`. Salah satu bendera boleh dihilangkan. Hasilnya `email: OK` /
`whatsapp: OK`, atau `GAGAL <alasan>`; kode keluar 1 bila ada kanal yang gagal.
Kunci tidak pernah dicetak. Env yang ditandai *Sensitive* di Vercel tertarik
kosong; isi nilainya langsung di `.env.smoke.local` sebelum menjalankan skrip.
