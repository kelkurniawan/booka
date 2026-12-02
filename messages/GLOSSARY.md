# Glosarium terjemahan

Mengikat untuk semua katalog `messages/<locale>/<namespace>.json`. Sumber: Global Constraints di
`docs/superpowers/plans/2026-12-02-bahasa-rilis-1.md`.

## Bahasa

| Kode | Label pemilih | Tag BCP 47 (`<html lang>`, `Intl`) |
| --- | --- | --- |
| `id` | Bahasa Indonesia | `id` |
| `en` | English | `en` |
| `zh` | 中文 | `zh-CN` (aksara sederhana) |
| `ja` | 日本語 | `ja` |

## Tetap sama di semua bahasa

- Rupiah tetap `Rp150.000` di semua bahasa. Nominal tidak ditulis di katalog: hasil `formatRupiah()`
  masuk sebagai argumen, misalnya `{amount}`.
- `WIB` tetap. Tanggal dan jam lewat `src/lib/format.ts` dengan parameter `locale`.
- `QRIS`, `Midtrans`, `Xendit` tidak diterjemahkan.

## Istilah

| Indonesia | English | 中文 | 日本語 |
| --- | --- | --- | --- |
| DP | Deposit | 定金 | 前金 |
| booking | Booking | 预约 | 予約 |
| pelanggan | Customer | 客户 | お客様 |
| invoice | Invoice | 发票 | 請求書 |
| lunas | Paid | 已付款 | 支払い済み |
| layanan | Service | 服务 | サービス |
| staf | Staff | 员工 | スタッフ |
| jadwal | Schedule | 日程 | スケジュール |

## Aturan katalog

- Kunci camelCase bertingkat. Teks `id` sama persis dengan teks lama di kode.
- Namespace wilayah merchant ada di keempat bahasa dengan kunci identik (`src/i18n/messages.test.ts`).
  Tidak ada fallback diam-diam ke bahasa lain.
