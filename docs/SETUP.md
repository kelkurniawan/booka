# Setup

Panduan menjalankan project dari nol. Butuh Node.js 20+ dan satu project
Supabase (cloud atau lokal).

Kalau ingin menjalankan lewat Docker dan melewati instalasi Node lokal, lihat
[DOCKER.md](DOCKER.md) — langkah 2 sampai 5 di bawah tetap berlaku.

## 1. Dependensi

```bash
npm install
```

`ffmpeg-static` (dipakai `/api/staff/clip`) mengunduh binary ffmpeg untuk OS
yang menjalankan `npm install`. Jangan menyalin `node_modules` dari Mac ke
server Linux; biarkan build (Vercel atau Docker) menjalankan `npm install`
sendiri supaya binary-nya cocok.

## 2. Environment

```bash
cp .env.example .env.local
```

Isi nilainya:

| Variabel | Dari mana | Wajib sejak |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API | Phase 1 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase → Project Settings → API Keys | Phase 1 |
| `NEXT_PUBLIC_APP_URL` | default `http://localhost:3000` | opsional |
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys | Phase 4 |
| `TOKEN_ENCRYPTION_KEY` | `openssl rand -base64 32` | Phase 3 |
| `IP_HASH_SALT` | `openssl rand -base64 32` (minimal 16 karakter); kosong = pakai `TOKEN_ENCRYPTION_KEY`; bila diisi kurang dari 16 karakter, `serverEnv()` melempar galat saat pertama dipakai | opsional |
| `ALLOW_SANDBOX_PAYMENTS` | `true` hanya untuk menguji kunci sandbox di produksi Vercel; bawaan kosong. Tanpa itu, `VERCEL_ENV=production` menolak kunci dan koneksi sandbox (BK108) | opsional |
| `MIDTRANS_*` / `XENDIT_*` | akun platform/partner gateway | Phase 3 |
| `CRON_SECRET` | `openssl rand -hex 32` | Phase 6 |
| `RESEND_API_KEY`, `EMAIL_FROM`, `WHATSAPP_*` | lihat [NOTIFIKASI.md](NOTIFIKASI.md) | opsional |
| `NEXT_PUBLIC_SENTRY_DSN` | sentry.io → Project Settings → Client Keys | opsional |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | sentry.io → Auth Tokens / Organization | opsional, unggah source map saat build |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | `npx web-push generate-vapid-keys`; subject `mailto:` email kontak | pengingat web push (F4) |
| `NEXT_PUBLIC_SUPPORT_WHATSAPP` | nomor WhatsApp dukungan Marky, format 62… | opsional, tombol bantuan |
| `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` | Vercel → Tokens / Project Settings | domain sendiri (Studio) |

`NEXT_PUBLIC_APP_URL` juga menjadi alamat webhook pembayaran
(`<APP_URL>/api/webhooks/midtrans` dan `/xendit`). Midtrans menerimanya lewat
header `X-Override-Notification` di setiap charge, tetapi hanya bila URL-nya
https publik. Xendit tidak punya header serupa: merchant wajib menempelkan URL
yang tampil di kartu Xendit `/dashboard/payments` ke Settings, Webhooks, baris
QR code. Tanpa webhook, booking QRIS yang sudah dibayar tetap PENDING lalu
dibatalkan cron `cancel-unpaid`.

### Format API key

Supabase mengganti pasangan anon/service-role JWT dengan **publishable key**
(`sb_publishable_…`) dan **secret key** (`sb_secret_…`). Project ini menerima
keduanya: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` didahulukan, dan
`NEXT_PUBLIC_SUPABASE_ANON_KEY` tetap dipakai kalau yang baru kosong. Begitu
pula `SUPABASE_SECRET_KEY` dengan `SUPABASE_SERVICE_ROLE_KEY`.

Publishable key aman berada di bundle browser — hak aksesnya ditentukan RLS.
Secret key sebaliknya: **melewati seluruh RLS**. Simpan hanya di `.env.local`
dan di environment variable hosting, jangan pernah jadi build arg Docker
(nilainya akan tersimpan permanen di layer image).

## 3. Migration database

Jalankan **semua file** di `supabase/migrations/` berurutan menurut nama, lewat
**Supabase Dashboard → SQL Editor**. Untuk menyalin semuanya sekaligus:

```bash
npm run db:print | pbcopy
```

Atau lewat Supabase CLI kalau project sudah di-link:

```bash
npx supabase db push
```

## 4. Kunci schema `private`

Buka **Project Settings → API → Exposed schemas**. Pastikan isinya hanya
`public` (dan `graphql_public` kalau dipakai). Schema `private` **tidak boleh**
ada di daftar itu — di sanalah token payment gateway merchant disimpan.

## 5. Konfigurasi Auth

**Authentication → URL Configuration**

- Site URL: `http://localhost:3000`
- Redirect URLs: tambahkan `http://localhost:3000/auth/callback`
  (dan URL produksi nanti, misal `https://marky.id/auth/callback`)

**Authentication → Providers → Email**: aktifkan.

Perhatikan setelan **Confirm email**:

- **Menyala** — merchant harus mengklik tautan konfirmasi sebelum bisa masuk.
  Lebih aman, tapi menambah satu perpindahan ke aplikasi email saat mendaftar.
- **Mati** — sesi langsung terbentuk begitu pendaftaran selesai. Konversi lebih
  tinggi, tapi email belum terverifikasi.

Halaman `/daftar` menangani keduanya: kalau Supabase tidak mengembalikan sesi,
merchant diarahkan ke layar "cek email"; kalau sesi langsung ada, merchant
lanjut ke onboarding tanpa berhenti.

**Authentication → Providers → Google**: aktifkan, lalu isi Client ID dan
Client Secret dari Google Cloud Console. Di Google Cloud, daftarkan
`https://<project-ref>.supabase.co/auth/v1/callback` sebagai Authorized
redirect URI.

**`NEXT_PUBLIC_APP_URL` wajib benar di produksi** (mis. `https://marky.id`).
Proxy memakainya untuk membedakan domain Marky dari domain sendiri merchant
Studio; nilai yang salah membuat halaman di domain merchant tidak dikenali.

## 6. Jalankan

```bash
npm run dev
```

Buka http://localhost:3000, klik **Mulai gratis**, masuk lewat email, lalu isi
halaman onboarding.

## Perintah lain

```bash
npm run check
```

Menjalankan typecheck, lint, dan build sekaligus.

## Verifikasi migration secara lokal

Migration diuji terhadap Postgres asli, bukan sekadar dibaca:

```bash
npm run docker:test
```

Jalankan ini setiap kali skema berubah. Rinciannya di [DOCKER.md](DOCKER.md).
