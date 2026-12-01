/**
 * Data murni preset akun demo, satu per sektor. Seeder (Task 4) menulisnya ke
 * tabel tujuan; tanpa I/O, tanpa acak, dan tanpa gambar (media dikosongkan).
 *
 * Konvensi bentuk: nilai memakai nama kolom tabel (snake_case) sehingga
 * pemetaan ke DB 1:1. Pengecualian yang disengaja:
 *  - relasi memakai `key` string (area, meja) atau indeks array (staf, lapangan,
 *    layanan); seeder yang membuat uuid-nya;
 *  - `orderingSettings` dan `capacity` mengikuti nama skema editor (camelCase,
 *    orderingSettingsSchema / capacitySettingsSchema);
 *  - `hours` = baris tabel `availability` (day_of_week 1..7 ISO, "HH:mm").
 *
 * Booking contoh: `daysAgo` positif = hari lalu (maks 30), negatif = hari
 * depan (maks 7), 0 = hari ini; `hour`/`minute` = jam dinding WIB.
 */
import type { PaymentMethod } from "@/lib/payments/methods";
import type {
  BannerColor,
  BookingStatus,
  BusinessCategory,
  CourtEnvironment,
  CourtSport,
  DepositType,
  DiningTableShape,
  PaymentMode,
  TableMode,
  ThemePreset,
} from "@/types/database";

import { demoCustomerPhone } from "./placeholder";
import type { DemoSector } from "./sectors";

export type DemoService = {
  name: string;
  description: string;
  price: number;
  duration_minutes: number;
  payment_mode: PaymentMode;
  deposit_type: DepositType | null;
  deposit_value: number | null;
  party_min: number | null;
  party_max: number | null;
  seat_duration_minutes: number | null;
};

export type DemoStaff = { name: string; role: string; bio: string; tags: string[] };

export type DemoCourts = {
  courts: {
    name: string;
    sport: CourtSport;
    environment: CourtEnvironment;
    surface: string | null;
    description: string | null;
    features: string[];
  }[];
  /** Kolom services.court_unit_minutes / court_max_minutes; min = lama main minimum. */
  unit_minutes: 30 | 60;
  min_minutes: number;
  max_minutes: number;
  /** Harga jam ramai (court_price_rules): satu aturan untuk banyak hari. */
  rules: { days: number[]; start: string; end: string; price_per_hour: number }[];
};

export type DemoDining = {
  tableMode: TableMode;
  capacity: { seatsPerSlot: number | null; tableHoldMinutes: number; autoJoinTables: boolean };
  areas: { key: string; name: string }[];
  tables: {
    key: string;
    area: string;
    name: string;
    min_seats: number;
    max_seats: number;
    shape: DiningTableShape;
    grid_x: number;
    grid_y: number;
    grid_w: number;
    grid_h: number;
    note: string | null;
    joinable_with?: string[];
  }[];
  menu: { name: string; items: { name: string; description: string; price: number }[] }[];
  orderingSettings: {
    enabled: boolean;
    payCashier: boolean;
    payOnline: boolean;
    taxEnabled: boolean;
    taxName: string;
    taxRate: number | null;
    taxInclusive: boolean;
  };
};

export type DemoVoucher = {
  code: string;
  kind: "PERCENT" | "FIXED";
  value: number;
  max_discount: number | null;
  min_spend: number | null;
  quota: number | null;
  starts_on: string | null;
  ends_on: string | null;
  one_per_phone: boolean;
  new_customer_only: boolean;
  is_public: true;
};

export type DemoBanner = {
  tag_text: string;
  title: string;
  body: string;
  color: BannerColor;
  cta_text: string | null;
  /** Seeder menautkan banner ke voucher pertama preset ini. */
  link_voucher: boolean;
};

export type DemoSampleBooking = {
  daysAgo: number;
  hour: number;
  minute?: number;
  serviceIndex: number;
  status: BookingStatus;
  paymentMode: PaymentMode;
  customerName: string;
  customerPhone: string;
  staffIndex?: number;
  courtIndex?: number;
  tableKey?: string;
  partySize?: number;
  /** Bawaan: seat_duration_minutes, lalu duration_minutes layanan. */
  durationMinutes?: number;
};

export type DemoPreset = {
  businessName: string;
  bio: string;
  category: BusinessCategory;
  themePresetId: ThemePreset;
  hours: { day_of_week: number; start_time: string; end_time: string }[];
  services: DemoService[];
  staff?: DemoStaff[];
  courts?: DemoCourts;
  dining?: DemoDining;
  vouchers: DemoVoucher[];
  banners: DemoBanner[];
  paymentMethods: PaymentMethod[];
  defaultPaymentMethod: PaymentMethod | null;
  sampleBookings: DemoSampleBooking[];
};

const svc = (
  name: string,
  description: string,
  price: number,
  duration_minutes: number,
  payment_mode: PaymentMode,
  deposit?: [DepositType, number],
  extra: Partial<Pick<DemoService, "party_min" | "party_max" | "seat_duration_minutes">> = {},
): DemoService => ({
  name,
  description,
  price,
  duration_minutes,
  payment_mode,
  deposit_type: deposit?.[0] ?? null,
  deposit_value: deposit?.[1] ?? null,
  party_min: null,
  party_max: null,
  seat_duration_minutes: null,
  ...extra,
});

const days = (from: number, to: number, start_time: string, end_time: string) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ day_of_week: from + i, start_time, end_time }));

const NAMES = [
  "Rina Kusuma", "Budi Santoso", "Citra Dewi", "Agus Prasetyo", "Putri Ayu", "Hendra Gunawan",
  "Siti Nurhaliza", "Yoga Pratama", "Lestari Wulan", "Dimas Anggara", "Mega Safitri", "Fajar Ramadhan",
];

type Row = [daysAgo: number, hour: number, serviceIndex: number, status: BookingStatus, at: Partial<DemoSampleBooking>];

/** Baris ringkas jadi booking contoh; mode bayar diturunkan dari layanannya, nama dan telepon dari urutan. */
function bookings(services: DemoService[], rows: Row[]): DemoSampleBooking[] {
  return rows.map(([daysAgo, hour, serviceIndex, status, at], i) => ({
    daysAgo,
    hour,
    serviceIndex,
    status,
    paymentMode: services[serviceIndex].payment_mode,
    customerName: NAMES[i % NAMES.length],
    customerPhone: demoCustomerPhone(i + 1),
    ...at,
  }));
}

const VOUCHER_BASE = { max_discount: null, min_spend: null, starts_on: null, ends_on: null, one_per_phone: true, new_customer_only: false, is_public: true } as const;
const PAY: PaymentMethod[] = ["qris", "va_bca", "shopeepay", "card"];
const PAY_BNI: PaymentMethod[] = ["qris", "va_bca", "va_bni", "shopeepay", "card"];

const salonServices = [
  svc("Potong rambut", "Konsultasi gaya, potong, dan tata rambut.", 85_000, 45, "FULL"),
  svc("Pewarnaan", "Warna rambut penuh dengan perawatan setelahnya.", 350_000, 120, "DEPOSIT", ["PERCENT", 30]),
  svc("Smoothing", "Lurus halus tahan berbulan-bulan.", 750_000, 180, "DEPOSIT", ["PERCENT", 30]),
  svc("Creambath", "Pijat kepala dan masker nutrisi rambut.", 120_000, 60, "FULL"),
];

const barberServices = [
  svc("Potong rambut", "Potong sesuai bentuk wajah, finishing pomade.", 60_000, 45, "FULL"),
  svc("Potong + keramas", "Potong, keramas, dan pijat kepala singkat.", 85_000, 60, "FULL"),
  svc("Cukur jenggot", "Cukur dan rapikan jenggot dengan handuk hangat.", 40_000, 30, "FULL"),
  svc("Pewarnaan", "Semir atau warna fashion, termasuk potong.", 250_000, 90, "DEPOSIT", ["FIXED", 75_000]),
];

const restoServices = [
  svc("Reservasi meja", "Pesan meja untuk makan di tempat. DP jadi bagian dari tagihan.", 100_000, 90, "DEPOSIT", ["FIXED", 50_000], {
    party_min: 1, party_max: 6, seat_duration_minutes: 90,
  }),
  svc("Reservasi grup", "Untuk rombongan, kami konfirmasi dulu ketersediaan meja.", 300_000, 120, "REQUEST", ["PERCENT", 30], {
    party_min: 7, party_max: 10, seat_duration_minutes: 120,
  }),
];

const courtServices = [
  svc("Sewa lapangan Padel", "Harga per jam. Jam ramai mengikuti tarif yang berlaku.", 200_000, 60, "DEPOSIT", ["PERCENT", 30]),
];

const klinikServices = [
  svc("Konsultasi dokter umum", "Pemeriksaan dan konsultasi, bayar di klinik.", 150_000, 20, "ON_SITE"),
  svc("Konsultasi dokter spesialis", "Kami konfirmasi jadwal dokter sebelum Anda membayar.", 350_000, 30, "REQUEST"),
  svc("Vaksinasi", "Vaksin sesuai jadwal dan anjuran dokter.", 250_000, 15, "FULL"),
  svc("Medical check-up dasar", "Pemeriksaan fisik dan lab dasar.", 500_000, 60, "DEPOSIT", ["PERCENT", 30]),
];

const fotoServices = [
  svc("Sesi foto studio individu", "Sesi di studio, 10 foto hasil edit.", 350_000, 60, "FULL"),
  svc("Sesi foto keluarga", "Sesi keluarga hingga 6 orang, 20 foto hasil edit.", 750_000, 90, "DEPOSIT", ["PERCENT", 30]),
  svc("Sesi foto konsep/tema", "Konsep dan properti disiapkan bersama, 30 foto hasil edit.", 1_200_000, 120, "DEPOSIT", ["PERCENT", 30]),
  svc("Cetak & edit foto tambahan", "Tambah cetak atau edit lanjutan untuk sesi sebelumnya.", 150_000, 30, "FULL"),
];

const kelasServices = [
  svc("Kelas yoga grup", "Kelas pagi untuk semua level.", 85_000, 60, "FULL"),
  svc("Kelas pilates grup", "Penguatan inti dengan matras.", 100_000, 60, "FULL"),
  svc("Sesi privat yoga", "Satu instruktur untuk Anda, program disesuaikan.", 250_000, 60, "DEPOSIT", ["PERCENT", 30]),
  svc("Yoga prenatal", "Gerakan aman untuk ibu hamil, bayar di studio.", 120_000, 60, "ON_SITE"),
];

const PRESETS: Record<DemoSector, DemoPreset> = {
  salon: {
    businessName: "Salon Kenanga Demo",
    bio: "Potong, warna, dan perawatan rambut dengan stylist berpengalaman.",
    category: "KECANTIKAN",
    themePresetId: "PASTEL",
    hours: days(1, 6, "09:00", "19:00"),
    services: salonServices,
    staff: [
      { name: "Ayu Lestari", role: "Stylist senior", bio: "Sepuluh tahun menata rambut, suka potongan natural.", tags: ["Potong", "Blow", "Creambath"] },
      { name: "Dewi Anggraini", role: "Colorist", bio: "Spesialis warna dan smoothing, ramah rambut sensitif.", tags: ["Warna", "Smoothing"] },
    ],
    vouchers: [{ ...VOUCHER_BASE, code: "SALON15", kind: "PERCENT", value: 15, max_discount: 75_000, quota: 100 }],
    banners: [{ tag_text: "Promo", title: "Diskon 15% perawatan pertama", body: "Pakai kode SALON15 saat memesan.", color: "ACCENT", cta_text: "Lihat voucher", link_voucher: true }],
    paymentMethods: PAY,
    defaultPaymentMethod: null,
    sampleBookings: bookings(salonServices, [
      [28, 10, 0, "PAID", { staffIndex: 0 }], [24, 13, 1, "PAID", { staffIndex: 1 }], [19, 11, 3, "PAID", { staffIndex: 0 }],
      [15, 14, 2, "CANCELLED", { staffIndex: 1 }], [11, 10, 0, "PAID", { staffIndex: 0 }], [7, 15, 1, "PAID", { staffIndex: 1 }],
      [3, 11, 3, "PAID", { staffIndex: 1 }], [1, 16, 0, "PAID", { staffIndex: 0 }],
      [-1, 10, 0, "PAID", { staffIndex: 0 }], [-2, 13, 1, "PENDING", { staffIndex: 1 }],
      [-4, 11, 2, "PAID", { staffIndex: 0 }], [-6, 15, 3, "PENDING", { staffIndex: 1 }],
    ]),
  },

  barbershop: {
    businessName: "Barbershop Garis Lurus Demo",
    bio: "Potong rapi, cukur bersih, suasana santai.",
    category: "KECANTIKAN",
    themePresetId: "BERANI",
    hours: days(1, 7, "10:00", "21:00"),
    services: barberServices,
    staff: [
      { name: "Rizky Pratama", role: "Barber", bio: "Jago fade dan potongan klasik.", tags: ["Fade", "Klasik"] },
      { name: "Bagus Setiawan", role: "Barber senior", bio: "Cukur jenggot dan pewarnaan fashion.", tags: ["Jenggot", "Warna"] },
    ],
    vouchers: [{ ...VOUCHER_BASE, code: "BARBER10", kind: "FIXED", value: 10_000, min_spend: 50_000, quota: 200 }],
    banners: [{ tag_text: "Hemat", title: "Potong + keramas lebih hemat", body: "Potongan Rp10.000 dengan kode BARBER10.", color: "DARK", cta_text: "Pakai kode", link_voucher: true }],
    paymentMethods: PAY_BNI,
    defaultPaymentMethod: "qris",
    sampleBookings: bookings(barberServices, [
      [29, 11, 0, "PAID", { staffIndex: 0 }], [25, 14, 1, "PAID", { staffIndex: 1 }], [20, 16, 2, "PAID", { staffIndex: 0 }],
      [14, 12, 3, "CANCELLED", { staffIndex: 1 }], [10, 18, 0, "PAID", { staffIndex: 0 }], [6, 13, 1, "PAID", { staffIndex: 1 }],
      [2, 19, 2, "PAID", { staffIndex: 0 }], [0, 15, 3, "PAID", { staffIndex: 1 }],
      [-1, 11, 0, "PAID", { staffIndex: 0 }], [-3, 17, 1, "PENDING", { staffIndex: 1 }],
      [-5, 14, 3, "PAID", { staffIndex: 1 }], [-7, 12, 2, "PENDING", { staffIndex: 0 }],
    ]),
  },

  restoran: {
    businessName: "Warung Selaras Demo",
    bio: "Masakan rumahan Nusantara. Pesan meja atau pesan langsung dari meja lewat QR.",
    category: "LAINNYA",
    themePresetId: "HANGAT",
    hours: days(1, 7, "10:00", "22:00"),
    services: restoServices,
    dining: {
      tableMode: "TABLE",
      capacity: { seatsPerSlot: null, tableHoldMinutes: 15, autoJoinTables: true },
      areas: [{ key: "dalam", name: "Ruang dalam" }, { key: "teras", name: "Teras" }],
      tables: [
        { key: "M1", area: "dalam", name: "M1", min_seats: 1, max_seats: 2, shape: "ROUND", grid_x: 1, grid_y: 1, grid_w: 3, grid_h: 3, note: null, joinable_with: ["M2"] },
        { key: "M2", area: "dalam", name: "M2", min_seats: 1, max_seats: 2, shape: "ROUND", grid_x: 5, grid_y: 1, grid_w: 3, grid_h: 3, note: null, joinable_with: ["M1"] },
        { key: "M3", area: "dalam", name: "M3", min_seats: 2, max_seats: 4, shape: "RECT", grid_x: 9, grid_y: 1, grid_w: 4, grid_h: 3, note: "Dekat jendela" },
        { key: "M4", area: "dalam", name: "M4", min_seats: 3, max_seats: 6, shape: "RECT", grid_x: 1, grid_y: 6, grid_w: 6, grid_h: 3, note: null },
        { key: "T1", area: "teras", name: "T1", min_seats: 1, max_seats: 2, shape: "ROUND", grid_x: 1, grid_y: 1, grid_w: 3, grid_h: 3, note: "Area merokok" },
        { key: "T2", area: "teras", name: "T2", min_seats: 4, max_seats: 10, shape: "RECT", grid_x: 5, grid_y: 1, grid_w: 8, grid_h: 3, note: "Cocok untuk rombongan" },
      ],
      menu: [
        {
          name: "Makanan",
          items: [
            { name: "Nasi goreng kampung", description: "Telur mata sapi, acar, dan kerupuk.", price: 32_000 },
            { name: "Ayam bakar madu", description: "Ayam kampung, sambal terasi, lalapan.", price: 42_000 },
            { name: "Soto ayam", description: "Kuah kuning, bihun, telur rebus.", price: 30_000 },
          ],
        },
        {
          name: "Minuman",
          items: [
            { name: "Es teh manis", description: "Teh tubruk dingin.", price: 8_000 },
            { name: "Es jeruk", description: "Jeruk peras segar.", price: 12_000 },
            { name: "Kopi susu gula aren", description: "Espresso, susu, gula aren.", price: 20_000 },
          ],
        },
        {
          name: "Camilan",
          items: [
            { name: "Tahu crispy", description: "Tahu goreng tepung, sambal kecap.", price: 18_000 },
            { name: "Pisang goreng keju", description: "Pisang kepok, keju parut, susu.", price: 20_000 },
          ],
        },
      ],
      orderingSettings: { enabled: true, payCashier: true, payOnline: true, taxEnabled: true, taxName: "PB1", taxRate: 10, taxInclusive: false },
    },
    vouchers: [{ ...VOUCHER_BASE, code: "MAKAN20", kind: "PERCENT", value: 20, max_discount: 40_000, min_spend: 100_000, quota: 100 }],
    banners: [{ tag_text: "Reservasi", title: "Pesan meja, DP jadi bagian tagihan", body: "Pakai kode MAKAN20 untuk potongan reservasi.", color: "SOFT", cta_text: "Pakai kode", link_voucher: true }],
    paymentMethods: PAY,
    defaultPaymentMethod: null,
    sampleBookings: bookings(restoServices, [
      [27, 12, 0, "PAID", { tableKey: "M1", partySize: 2 }], [22, 19, 0, "PAID", { tableKey: "M4", partySize: 5 }],
      [17, 18, 1, "PAID", { tableKey: "T2", partySize: 8 }], [13, 13, 0, "CANCELLED", { tableKey: "M3", partySize: 4 }],
      [9, 19, 0, "PAID", { tableKey: "T1", partySize: 2 }], [5, 12, 0, "PAID", { tableKey: "M2", partySize: 2 }],
      [2, 19, 1, "PAID", { tableKey: "T2", partySize: 9 }], [0, 20, 0, "PAID", { tableKey: "M4", partySize: 6 }],
      [-1, 19, 0, "PAID", { tableKey: "M3", partySize: 3 }], [-2, 18, 1, "REQUESTED", { tableKey: "T2", partySize: 8 }],
      [-4, 12, 0, "PENDING", { tableKey: "M1", partySize: 2 }], [-6, 20, 0, "PAID", { tableKey: "T1", partySize: 2 }],
    ]),
  },

  lapangan: {
    businessName: "Padel Arena Demo",
    bio: "Dua lapangan padel, indoor dan outdoor berkanopi. Pesan jam, pilih lapangan.",
    category: "OLAHRAGA",
    themePresetId: "MALAM",
    hours: days(1, 7, "07:00", "23:00"),
    services: courtServices,
    courts: {
      courts: [
        { name: "Padel 1", sport: "PADEL", environment: "INDOOR", surface: "Rumput sintetis", description: "Lapangan indoor ber-AC dengan lampu LED.", features: ["AC", "Lampu LED", "Sewa raket"] },
        { name: "Padel 2", sport: "PADEL", environment: "OUTDOOR_BERATAP", surface: "Rumput sintetis", description: "Outdoor berkanopi, tetap bisa main saat hujan.", features: ["Beratap", "Tribun kecil"] },
      ],
      unit_minutes: 30,
      min_minutes: 60,
      max_minutes: 120,
      rules: [
        { days: [1, 2, 3, 4, 5], start: "17:00", end: "22:00", price_per_hour: 280_000 },
        { days: [6, 7], start: "08:00", end: "22:00", price_per_hour: 300_000 },
      ],
    },
    vouchers: [{ ...VOUCHER_BASE, code: "MAINPADEL", kind: "FIXED", value: 25_000, min_spend: 200_000, quota: 150 }],
    banners: [{ tag_text: "Weekday", title: "Main siang lebih murah", body: "Tarif jam sepi berlaku Senin sampai Jumat sebelum 17.00.", color: "DARK", cta_text: null, link_voucher: false }],
    paymentMethods: PAY_BNI,
    defaultPaymentMethod: "qris",
    sampleBookings: bookings(courtServices, [
      [29, 18, 0, "PAID", { courtIndex: 0, durationMinutes: 60 }], [26, 19, 0, "PAID", { courtIndex: 1, durationMinutes: 90 }],
      [21, 9, 0, "PAID", { courtIndex: 0, durationMinutes: 120 }], [16, 20, 0, "CANCELLED", { courtIndex: 1, durationMinutes: 60 }],
      [12, 18, 0, "PAID", { courtIndex: 0, durationMinutes: 90 }], [8, 19, 0, "PAID", { courtIndex: 1, durationMinutes: 60 }],
      [4, 10, 0, "PAID", { courtIndex: 0, durationMinutes: 120 }], [1, 20, 0, "PAID", { courtIndex: 1, durationMinutes: 90 }],
      [-1, 18, 0, "PAID", { courtIndex: 0, durationMinutes: 60 }], [-2, 19, 0, "PENDING", { courtIndex: 1, durationMinutes: 90 }],
      [-4, 9, 0, "PAID", { courtIndex: 1, durationMinutes: 120 }], [-6, 20, 0, "PENDING", { courtIndex: 0, durationMinutes: 60 }],
    ]),
  },

  klinik: {
    businessName: "Klinik Sehat Pratama Demo",
    bio: "Praktik dokter umum dan spesialis. Reservasi jadwal tanpa antre.",
    category: "KESEHATAN",
    themePresetId: "BERSIH",
    hours: days(1, 6, "08:00", "17:00"),
    services: klinikServices,
    staff: [
      { name: "dr. Maya Sari", role: "Dokter umum", bio: "Melayani konsultasi harian, vaksinasi, dan check-up.", tags: ["Umum", "Vaksinasi"] },
      { name: "dr. Hendra Wijaya, Sp.PD", role: "Spesialis penyakit dalam", bio: "Praktik Selasa sampai Sabtu, pasien dewasa.", tags: ["Penyakit dalam"] },
    ],
    vouchers: [{ ...VOUCHER_BASE, code: "SEHAT10", kind: "PERCENT", value: 10, max_discount: 50_000, min_spend: 250_000, quota: 100 }],
    banners: [{ tag_text: "Check-up", title: "Medical check-up dasar lebih ringan", body: "Pakai kode SEHAT10 untuk potongan 10%.", color: "SOFT", cta_text: "Lihat voucher", link_voucher: true }],
    paymentMethods: PAY,
    defaultPaymentMethod: null,
    sampleBookings: bookings(klinikServices, [
      [28, 9, 0, "CONFIRMED", { staffIndex: 0 }], [23, 10, 1, "PAID", { staffIndex: 1 }], [18, 11, 2, "PAID", { staffIndex: 0 }],
      [13, 13, 3, "PAID", { staffIndex: 0 }], [9, 9, 0, "CANCELLED", { staffIndex: 0 }], [5, 14, 1, "CANCELLED", { staffIndex: 1 }],
      [2, 10, 0, "CONFIRMED", { staffIndex: 0 }], [0, 15, 2, "PAID", { staffIndex: 0 }],
      [-1, 9, 0, "CONFIRMED", { staffIndex: 0 }], [-2, 10, 1, "REQUESTED", { staffIndex: 1 }],
      [-4, 13, 3, "PAID", { staffIndex: 0 }], [-6, 11, 1, "REQUESTED", { staffIndex: 1 }],
    ]),
  },

  fotografer: {
    businessName: "Studio Lensa Senja Demo",
    bio: "Foto studio, keluarga, dan konsep tematik. Hasil edit dikirim dalam tujuh hari.",
    category: "FOTOGRAFI",
    themePresetId: "ELEGAN",
    hours: days(2, 7, "09:00", "18:00"),
    services: fotoServices,
    staff: [
      { name: "Galih Nugroho", role: "Fotografer utama", bio: "Spesialis potret dan keluarga, gaya natural.", tags: ["Potret", "Keluarga"] },
      { name: "Sinta Maharani", role: "Fotografer & retoucher", bio: "Foto konsep dan retouch halus.", tags: ["Konsep", "Retouch"] },
    ],
    vouchers: [{ ...VOUCHER_BASE, code: "LENSA100", kind: "FIXED", value: 100_000, min_spend: 750_000, quota: 50 }],
    banners: [{ tag_text: "Paket keluarga", title: "Potongan Rp100.000 sesi keluarga", body: "Berlaku untuk sesi minimal Rp750.000 dengan kode LENSA100.", color: "ACCENT", cta_text: "Pakai kode", link_voucher: true }],
    paymentMethods: PAY_BNI,
    defaultPaymentMethod: "va_bca",
    sampleBookings: bookings(fotoServices, [
      [29, 10, 0, "PAID", { staffIndex: 0 }], [25, 13, 2, "PAID", { staffIndex: 1 }], [20, 10, 1, "PAID", { staffIndex: 0 }],
      [15, 14, 2, "CANCELLED", { staffIndex: 1 }], [11, 11, 3, "PAID", { staffIndex: 0 }], [7, 13, 1, "PAID", { staffIndex: 0 }],
      [3, 10, 2, "PAID", { staffIndex: 1 }], [1, 15, 0, "PAID", { staffIndex: 0 }],
      [-1, 10, 1, "PAID", { staffIndex: 0 }], [-2, 13, 2, "PENDING", { staffIndex: 1 }],
      [-4, 11, 0, "PAID", { staffIndex: 1 }], [-6, 14, 1, "PENDING", { staffIndex: 0 }],
    ]),
  },

  kelas: {
    businessName: "Studio Yoga Teduh Demo",
    bio: "Kelas yoga dan pilates grup serta sesi privat. Pilih jadwal, datang bawa matras.",
    category: "KESEHATAN",
    themePresetId: "HANGAT",
    hours: days(1, 6, "06:00", "20:00"),
    services: kelasServices,
    staff: [
      { name: "Laras Wulandari", role: "Instruktur yoga", bio: "Bersertifikat RYT 200, kelas lembut untuk pemula.", tags: ["Hatha", "Prenatal"] },
      { name: "Kevin Hartono", role: "Instruktur pilates", bio: "Fokus postur dan kekuatan inti.", tags: ["Pilates", "Postur"] },
    ],
    vouchers: [{ ...VOUCHER_BASE, code: "YOGA20", kind: "PERCENT", value: 20, max_discount: 50_000, quota: 100, new_customer_only: true }],
    banners: [{ tag_text: "Kelas pertama", title: "Coba kelas pertama lebih murah", body: "Pelanggan baru, pakai kode YOGA20.", color: "SOFT", cta_text: "Pakai kode", link_voucher: true }],
    paymentMethods: PAY,
    defaultPaymentMethod: "qris",
    sampleBookings: bookings(kelasServices, [
      [29, 7, 0, "PAID", { staffIndex: 0 }], [26, 18, 1, "PAID", { staffIndex: 1 }], [21, 7, 0, "PAID", { staffIndex: 0 }],
      [16, 10, 3, "CONFIRMED", { staffIndex: 0 }], [12, 18, 1, "CANCELLED", { staffIndex: 1 }], [8, 8, 2, "PAID", { staffIndex: 0 }],
      [4, 18, 1, "PAID", { staffIndex: 1 }], [1, 7, 0, "PAID", { staffIndex: 0 }],
      [-1, 7, 0, "PAID", { staffIndex: 0 }], [-2, 18, 1, "PENDING", { staffIndex: 1 }],
      [-4, 10, 3, "CONFIRMED", { staffIndex: 0 }], [-6, 8, 2, "PAID", { staffIndex: 0 }],
    ]),
  },
};

export function demoPreset(sector: DemoSector): DemoPreset {
  return PRESETS[sector];
}
