export type IndustrySlug =
  | "salon"
  | "barbershop"
  | "restoran"
  | "fotografer"
  | "klinik"
  | "kelas"
  | "lapangan";

/** FAQ yang dipakai beberapa jenis usaha; teksnya `industries.sharedFaqs.<kunci>`. */
export type SharedFaq = "dp" | "reschedule";

/**
 * Data halaman /untuk/<slug>. Teksnya di katalog `industries.<slug>` (dibaca lewat
 * industryText di landing-text.ts): FAQ milik jenis usaha itu tampil dulu, lalu `sharedFaqs`.
 * Contoh halaman usaha memakai `examples.biz.<example>` di katalog `landing`.
 */
export type Industry = {
  slug: IndustrySlug;
  example: string;
  sharedFaqs: readonly SharedFaq[];
};

// Klaim pengingat dan pindah jadwal sama dengan beranda: pengingat H-1 plus
// opsional pagi hari H (WhatsApp, email, web push) untuk Pro dan Studio
// (selama masa awal gratis untuk semua, lihat `availability` di katalog landing);
// pelanggan pindah jadwal sendiri hanya bila merchant mengizinkan.
export const INDUSTRIES: readonly Industry[] = [
  { slug: "salon", example: "riasbysekar", sharedFaqs: ["dp", "reschedule"] },
  { slug: "barbershop", example: "pangkasrapi", sharedFaqs: ["dp"] },
  { slug: "restoran", example: "terasdago", sharedFaqs: [] },
  { slug: "fotografer", example: "lensarumah", sharedFaqs: ["dp", "reschedule"] },
  { slug: "klinik", example: "klinikbundasehat", sharedFaqs: ["dp"] },
  { slug: "kelas", example: "studionapas", sharedFaqs: ["dp", "reschedule"] },
  { slug: "lapangan", example: "arenasenja", sharedFaqs: ["dp"] },
];

export function industryBySlug(slug: string): Industry | undefined {
  return INDUSTRIES.find((i) => i.slug === slug);
}
