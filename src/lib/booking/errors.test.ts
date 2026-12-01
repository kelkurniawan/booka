// Test unit untuk src/lib/booking/errors.ts.
//
// Memastikan errcode Postgres dari create_booking (lihat
// supabase/migrations/20260730000700_create_booking.sql, diuji lewat
// supabase/tests/99_verify.sql bagian 11) selalu terpetakan ke pesan
// Indonesia yang aman + status HTTP yang benar -- bukan teks Postgres mentah.
import assert from "node:assert/strict";
import { test } from "node:test";

import { keepsIdempotencyKey, mapBookingError, mapPublicBookingError } from "./errors";

test("23P01 (bookings_no_overlap) -> 409, pesan slot direbut", () => {
  const result = mapBookingError("23P01");
  assert.equal(result.status, 409);
  assert.match(result.message, /baru saja dipesan orang lain/);
});

test("P0002 (kuota bulanan) -> 409, pesan kuota", () => {
  const result = mapBookingError("P0002");
  assert.equal(result.status, 409);
  assert.match(result.message, /tidak menerima pesanan baru/);
});

test("BK001 (di luar jam kerja) -> 409, pesan jam kerja", () => {
  const result = mapBookingError("BK001");
  assert.equal(result.status, 409);
  assert.match(result.message, /di luar jam kerja/);
});

test("P0005 (layanan tidak ditemukan/nonaktif) -> 404", () => {
  const result = mapBookingError("P0005");
  assert.equal(result.status, 404);
  assert.match(result.message, /Layanan tidak ditemukan/);
});

test("P0006 (slot sudah lewat) -> 409, pesan jam sudah lewat", () => {
  const result = mapBookingError("P0006");
  assert.equal(result.status, 409);
  assert.match(result.message, /sudah lewat/);
});

test("BK020 (batas booking aktif per nomor) -> 409", () => {
  assert.equal(mapBookingError("BK020").status, 409);
});

test("BK021 (pembayaran belum diaktifkan) -> 409, pesan pembayaran", () => {
  const result = mapBookingError("BK021");
  assert.equal(result.status, 409);
  assert.equal(result.message, "Merchant belum mengaktifkan pembayaran");
});

test("BK022 (nominal di bawah minimum QRIS) -> 409", () => {
  const result = mapBookingError("BK022");
  assert.equal(result.status, 409);
  assert.equal(result.message, "Nominal pembayaran terlalu kecil untuk QRIS. Hubungi merchant.");
});

test("errcode tak dikenal -> 500, pesan generik (tidak membocorkan detail Postgres)", () => {
  const result = mapBookingError("42P01");
  assert.equal(result.status, 500);
  assert.equal(result.message, "Gagal membuat booking, silakan coba lagi.");
});

test("errcode null/undefined -> 500, pesan generik", () => {
  assert.equal(mapBookingError(null).status, 500);
  assert.equal(mapBookingError(undefined).status, 500);
});

test("BK050-BK056 (voucher) -> status dan pesan sesuai", () => {
  assert.equal(mapBookingError("BK050").status, 404);
  assert.equal(mapBookingError("BK050").message, "Kode voucher tidak ditemukan atau sudah tidak berlaku.");
  assert.equal(mapBookingError("BK051").status, 409);
  assert.equal(mapBookingError("BK052").message, "Kuota voucher ini sudah habis.");
  assert.equal(mapBookingError("BK053").message, "Nomor WhatsApp ini sudah memakai voucher ini.");
  assert.equal(mapBookingError("BK054").message, "Harga layanan belum memenuhi minimal transaksi voucher ini.");
  assert.equal(mapBookingError("BK055").status, 409);
  assert.equal(mapBookingError("BK055").message, "Voucher ini tidak berlaku untuk layanan yang dipilih.");
  assert.equal(mapBookingError("BK056").message, "Voucher ini khusus pelanggan baru.");
});

test("BK057-BK058 (target banner) -> 409 dan pesan sesuai", () => {
  assert.equal(mapBookingError("BK057").status, 409);
  assert.equal(
    mapBookingError("BK057").message,
    "Target banner harus voucher publik atau layanan milik Anda sendiri.",
  );
  assert.equal(mapBookingError("BK058").status, 409);
  assert.equal(
    mapBookingError("BK058").message,
    "Voucher ini dipakai banner. Ganti target banner dulu sebelum menjadikannya rahasia.",
  );
});

test("kode kapasitas restoran (BK060, BK061, BK062, BK063, BK064) terpetakan", () => {
  assert.equal(mapBookingError("BK060").status, 409);
  assert.equal(mapBookingError("BK061").status, 409);
  assert.equal(mapBookingError("BK062").status, 409);
  assert.equal(mapBookingError("BK063").status, 422);
  assert.equal(mapBookingError("BK064").status, 422);
});

test("route publik: BK053 dan BK056 jadi satu respons 409 tanpa code", () => {
  const a = mapPublicBookingError("BK053");
  const b = mapPublicBookingError("BK056");
  assert.deepEqual(a, b);
  assert.equal(a.mapped.status, 409);
  assert.equal(a.code, undefined);
  assert.match(a.mapped.message, /^Voucher tidak berlaku untuk booking ini\./);
  assert.equal(mapPublicBookingError("BK052").code, "BK052");
  assert.equal(mapPublicBookingError("XX999").code, undefined);
});

test("BK037 (di atas batas QRIS) -> 422, pesan batas Rp10.000.000", () => {
  const result = mapBookingError("BK037");
  assert.equal(result.status, 422);
  assert.match(result.message, /maksimal Rp10\.000\.000/);
});

test("BK070/BK071/BK072 -> pesan lapangan", () => {
  assert.equal(mapBookingError("BK070").status, 409);
  assert.equal(mapBookingError("BK071").status, 422);
  assert.match(mapBookingError("BK072").message, /Semua lapangan penuh untuk .* di tanggal ini/);
});

test("route publik /api/bookings: setiap errcode lapangan dan RPC terpetakan (status, code, pesan)", () => {
  const table: [string, number, string][] = [
    ["BK070", 409, "Lapangan yang dipilih tidak tersedia. Pilih lapangan lain atau Mana saja."],
    ["BK071", 422, "Lama main tidak valid untuk layanan ini."],
    ["BK072", 409, "Semua lapangan penuh untuk lama main ini di tanggal ini. Coba lama main lebih singkat atau pilih tanggal lain."],
    ["BK073", 409, "Jam baru harganya lebih tinggi. Hubungi merchant untuk pindah ke jam ini."],
    ["BK001", 409, "Slot yang dipilih di luar jam kerja merchant, silakan pilih jadwal lain."],
    ["BK054", 409, "Harga layanan belum memenuhi minimal transaksi voucher ini."],
    ["23P01", 409, "Jam tersebut baru saja dipesan orang lain, silakan pilih jadwal lain."],
    ["22023", 422, "Data tidak valid. Periksa isian lalu coba lagi."],
    ["23514", 422, "Data tidak valid. Periksa isian lalu coba lagi."],
    ["23503", 409, "Lapangan atau layanan yang dipilih tidak cocok. Muat ulang halaman lalu coba lagi."],
    ["42501", 403, "Anda tidak punya akses untuk tindakan ini."],
  ];
  for (const [errcode, status, message] of table) {
    const { mapped, code } = mapPublicBookingError(errcode);
    assert.equal(mapped.status, status, errcode);
    assert.equal(mapped.message, message, errcode);
    assert.equal(code, errcode, errcode);
  }
});

test("error PostgREST/jaringan (PGRST202, 23505, null) -> 500 generik tanpa code", () => {
  for (const errcode of ["PGRST202", "PGRST116", "23505", "57014", null]) {
    const { mapped, code } = mapPublicBookingError(errcode);
    assert.equal(mapped.status, 500);
    assert.equal(mapped.message, "Gagal membuat booking, silakan coba lagi.");
    assert.equal(code, undefined);
  }
});

test("55P03 (lock_timeout) -> 503 dengan code BUSY", () => {
  assert.deepEqual(mapBookingError("55P03"), { status: 503, message: "Sedang ramai, coba lagi sebentar." });
  const { mapped, code } = mapPublicBookingError("55P03");
  assert.equal(mapped.status, 503);
  assert.equal(mapped.message, "Sedang ramai, coba lagi sebentar.");
  assert.equal(code, "BUSY");
  // Kode lain tetap jatuh ke 500 generik, bukan BUSY.
  assert.equal(mapPublicBookingError("57014").code, undefined);
});

test("keepsIdempotencyKey: hanya BUSY dan BK111 mempertahankan kunci", () => {
  assert.equal(keepsIdempotencyKey("BUSY"), true);
  assert.equal(keepsIdempotencyKey("BK111"), true);
  for (const code of [undefined, "BK109", "GATEWAY", "23P01", "55P03"]) assert.equal(keepsIdempotencyKey(code), false, code);
});
