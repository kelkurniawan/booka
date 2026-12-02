/**
 * Teks dokumen invoice dan struk. Dokumen ini dipegang pelanggan (halaman pengunjung, selalu
 * Indonesia) dan isinya dibangun src/lib/invoice dalam bahasa Indonesia, jadi dokumennya tidak
 * ikut bahasa dashboard. Bilah cetak (PrintToolbar) menerima teks terjemahan lewat prop `labels`.
 */
export const DOC_LABELS = {
  taxId: "NPWP",
  number: "Nomor",
  issued: "Diterbitkan",
  created: "Dibuat",
  bookingCode: "Kode booking",
  orderCode: "Kode pesanan",
  showCode: "Tunjukkan kode ini saat datang.",
  billedTo: "Ditagihkan kepada",
  whatsapp: "WhatsApp",
  schedule: "Jadwal",
  details: "Rincian",
  amount: "Jumlah",
  total: "Total",
  restOnSite: "Sisa dibayar di tempat",
  unpaid: "Belum dibayar",
  paymentId: "ID pembayaran",
  bookingPage: "Halaman booking",
  madeWith: "Dibuat lewat Marky",
  // Struk kasir
  rcNo: "No",
  rcDate: "Tanggal",
  rcCode: "Kode",
  rcTable: "Meja",
  rcCustomer: "Pelanggan",
  rcSubtotal: "Subtotal",
  rcPaid: "Dibayar",
  rcRestOnSite: "Sisa di tempat",
  rcPay: "Bayar",
  rcStatus: "Status",
  rcThanks: "Terima kasih",
} as const;

export type PrintToolbarLabels = {
  a4: string;
  "80": string;
  "58": string;
  formatGroup: string;
  back: string;
  print: string;
  pdf: string;
};

export const PRINT_LABELS: PrintToolbarLabels = {
  a4: "Invoice A4",
  "80": "Struk kasir 80 mm",
  "58": "Struk kasir 58 mm",
  formatGroup: "Format cetak",
  back: "Kembali",
  print: "Cetak",
  pdf: "Unduh PDF",
};
