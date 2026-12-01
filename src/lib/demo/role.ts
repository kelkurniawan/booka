import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

/**
 * Apakah merchant ini akun demo (`demo_role` terisi). Gagal tertutup: galat
 * query atau baris tidak ada dihitung BUKAN demo, jadi aturan sandbox produksi
 * (BK108) tetap berlaku. Admin client: wajib difilter id merchant.
 */
export async function merchantIsDemo(admin: SupabaseClient<Database>, merchantId: string): Promise<boolean> {
  const { data, error } = await admin.from("merchants").select("demo_role").eq("id", merchantId).maybeSingle();
  // Konsekuensi: webhook sandbox akun demo yang kebetulan gagal dibaca diabaikan (200), bukan dilunasi.
  if (error) {
    console.error("[demo] gagal membaca demo_role, dianggap bukan demo", { merchantId, error });
    return false;
  }
  return data?.demo_role != null;
}
