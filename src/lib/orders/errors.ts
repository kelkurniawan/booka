/** Errcode pesanan meja -> status HTTP dan pesan Indonesia. Lihat docs/ERROR-CODES.md. */
export type OrderError = { code: string; status: number; message: string };

const ERRORS: Record<string, Omit<OrderError, "code">> = {
  BK090: { status: 409, message: "Restoran sedang tidak menerima pesanan dari meja ini. Silakan pesan lewat staf." },
  BK091: { status: 409, message: "Ada menu yang baru saja habis. Muat ulang menu, lalu pesan lagi." },
  BK092: { status: 422, message: "Pesanan tidak valid. Periksa isian lalu coba lagi." },
  BK093: { status: 409, message: "Terlalu banyak pesanan yang belum dibayar. Selesaikan pembayaran lewat staf dulu." },
  BK094: { status: 409, message: "Cara bayar itu sedang tidak tersedia. Pilih cara lain." },
  BK095: { status: 409, message: "Harga atau pajak baru saja berubah. Periksa total baru, lalu kirim lagi." },
  BK096: { status: 409, message: "Status pesanan sudah berubah. Muat ulang lalu coba lagi." },
  BK097: { status: 409, message: "Pesanan ini belum lunas." },
  BK098: { status: 403, message: "Pesan dari meja tersedia di paket Pro dan Studio." },
  BK099: { status: 404, message: "Meja atau pesanan tidak ditemukan." },
  BK100: { status: 422, message: "Jumlah meja harus 1 sampai 100, dengan total paling banyak 100 meja." },
  BK101: { status: 409, message: "Hubungkan payment gateway di menu Pembayaran sebelum menyalakan bayar online." },
  BK102: { status: 422, message: "Nominal pembayaran tidak cocok." },
  BK111: { status: 409, message: "Pembayaran sedang disiapkan, coba lagi sebentar." },
};

// lock_timeout (55P03): kunci merchant tertahan lebih dari 3 detik. Kode stabil BUSY, bukan SQLSTATE.
const BUSY_ORDER_ERROR: OrderError = { code: "BUSY", status: 503, message: "Sedang ramai, coba lagi sebentar." };

export const GENERIC_ORDER_ERROR: OrderError = {
  code: "ORDER_FAILED",
  status: 500,
  message: "Terjadi gangguan. Coba lagi sebentar lagi.",
};

/** Kode tak dikenal jatuh ke kode dan pesan umum; kode dan teks Postgres tidak pernah diteruskan. */
export function mapOrderError(code: string | null | undefined): OrderError {
  if (code === "55P03") return BUSY_ORDER_ERROR;
  return code && ERRORS[code] ? { code, ...ERRORS[code] } : GENERIC_ORDER_ERROR;
}
