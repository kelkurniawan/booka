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
];
