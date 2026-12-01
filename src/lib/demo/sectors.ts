/**
 * Tujuh sektor akun demo. Urutan, username, dan label dipakai panel Pengaturan,
 * seeder, dan bilah demo di dashboard. Modul murni (tanpa server-only).
 */
export const DEMO_SECTORS = ["salon", "barbershop", "restoran", "lapangan", "klinik", "fotografer", "kelas"] as const;

export type DemoSector = (typeof DEMO_SECTORS)[number];

export const DEMO_SECTOR_INFO: Record<
  DemoSector,
  {
    label: string;
    username: string;
    /**
     * Slug `business_type_slug` di src/lib/business/catalog.ts. Null untuk restoran:
     * katalog belum punya jenis usaha restoran, jadi layanannya bukan dari template.
     */
    catalogTypeSlug: string | null;
  }
> = {
  salon: { label: "Salon", username: "demo-salon", catalogTypeSlug: "salon-rambut" },
  barbershop: { label: "Barbershop", username: "demo-barbershop", catalogTypeSlug: "barbershop" },
  restoran: { label: "Restoran", username: "demo-restoran", catalogTypeSlug: null },
  lapangan: { label: "Lapangan", username: "demo-lapangan", catalogTypeSlug: "padel" },
  klinik: { label: "Klinik", username: "demo-klinik", catalogTypeSlug: "klinik" },
  fotografer: { label: "Fotografer", username: "demo-fotografer", catalogTypeSlug: "studio-foto" },
  kelas: { label: "Kelas", username: "demo-kelas", catalogTypeSlug: "yoga-pilates" },
};

export function isDemoSector(value: unknown): value is DemoSector {
  return typeof value === "string" && (DEMO_SECTORS as readonly string[]).includes(value);
}
