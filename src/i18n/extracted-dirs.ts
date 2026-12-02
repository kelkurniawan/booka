/**
 * Direktori yang teks UI-nya sudah pindah ke katalog; no-hardcoded-text.test.ts memindai berkas .tsx
 * di sini. Tiap entri hanya mencakup berkas langsung di direktori itu: subdirektori didaftarkan
 * sendiri. Path relatif terhadap akar repo, misal "src/app/dashboard/billing".
 */
export const EXTRACTED_DIRS: string[] = [
  "src/app/dashboard",
  "src/app/dashboard/_today",
  "src/app/dashboard/billing",
  "src/app/dashboard/demo",
  "src/components/layout",
  "src/app/dashboard/bookings",
  "src/app/dashboard/bookings/baru",
  "src/app/dashboard/bookings/[id]/invoice",
  "src/app/dashboard/jadwal",
  "src/components/schedule",
  "src/components/booking",
  "src/components/invoice",
  "src/app/dashboard/services",
  "src/app/dashboard/availability",
  "src/app/dashboard/staf",
  "src/app/dashboard/pesanan-meja",
  "src/app/dashboard/pesanan-meja/cetak",
  "src/app/dashboard/pesanan-meja/invoice/[id]",
  "src/app/dashboard/denah",
  "src/app/dashboard/lapangan",
  "src/app/dashboard/halaman",
  "src/app/dashboard/promosi",
  "src/app/dashboard/promosi/voucher",
  "src/app/dashboard/tautan",
  "src/app/dashboard/iklan",
  "src/app/onboarding",
  "src/app/onboarding/steps",
  "src/components/onboarding",
];
