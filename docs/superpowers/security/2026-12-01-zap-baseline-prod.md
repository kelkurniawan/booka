# OWASP ZAP baseline (pasif) produksi, 2026-12-01

Target: `https://booka-azure.vercel.app`, `zap-baseline.py -m 3` (spider 3 menit, aturan pasif saja; tidak ada lalu lintas serangan). Hasil: FAIL 0, WARN 10, PASS 58.

| Aturan | Risiko | Temuan | Penilaian |
| --- | --- | --- | --- |
| 10055 CSP: wildcard, `script-src`/`style-src` | Sedang | CSP hanya `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`, tanpa `default-src`/`script-src` | Nyata. Sama dengan temuan L5 tinjauan kode. Tindak lanjut terpisah: CSP ber-nonce (menyentuh pixel dan halaman publik). |
| 10098 Cross-Domain Misconfiguration | Sedang | `Access-Control-Allow-Origin: *` pada `/`, aset `_next/static`, `robots.txt` | Rendah. Berasal dari Vercel untuk aset statis dan halaman prerender publik; tanpa `Access-Control-Allow-Credentials`, tidak ada data bersesi. `/masuk` tidak mengirim header ini. |
| 10202 Absence of Anti-CSRF Tokens | Sedang (keyakinan rendah) | Form `/masuk` tanpa token | Positif palsu untuk Server Actions Next (pemeriksaan `Origin` bawaan). Tetap cek `serverActions.allowedOrigins` saat domain sendiri dipakai. |
| 10031 User Controllable HTML Attribute | Info | Parameter `next` di `/masuk` dipantulkan ke atribut | React meng-escape nilainya; tidak ada XSS. Terkait M4 (open redirect) yang diperbaiki di Task 4. |
| 90004 COEP tidak ada | Info | `Cross-Origin-Embedder-Policy` tidak dikirim | Diterima; COEP memblokir pixel dan font pihak ketiga. |
| 10015, 10049, 10050 cache | Info | Halaman publik bisa di-cache | Diterima untuk halaman publik; halaman bersesi tidak ter-cache (diverifikasi di tinjauan kode lewat header Next). |
| 10109, 10111 | Info | Aplikasi modern, permintaan autentikasi | Informasi saja. |

Header keamanan yang sudah ada dan lolos: HSTS `max-age=63072000; includeSubDomains; preload`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `X-Content-Type-Options` (aturan 10021 lolos), cookie SameSite (10054 lolos).

Pemindaian aktif belum dijalankan; menunggu stack Supabase lokal (lihat rencana Task 7).
