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

/** BK118: pesan saat sesi akun demo mencoba menyetel kata sandi atau mengganti username. */
export const DEMO_LOCKED_MESSAGE = "Akun demo tidak bisa diubah dari sini.";

/**
 * Sesi akun DEMO tidak boleh menyetel kata sandi atau mengganti username, supaya akun
 * demo tidak bisa dijadikan akun tetap. `nextUsername` undefined = ganti kata sandi;
 * username yang sama dengan sekarang boleh (form profil selalu mengirimnya).
 * Klien sesi (RLS: hanya baris sendiri). Kembali `BK118`, `read_failed`, atau null bila boleh.
 */
export async function demoAccountGuard(
  client: SupabaseClient<Database>,
  userId: string,
  nextUsername?: string,
): Promise<"BK118" | "read_failed" | null> {
  const { data, error } = await client.from("merchants").select("demo_role, username").eq("id", userId).maybeSingle();
  if (error) {
    console.error("[demo] gagal membaca demo_role sesi", { userId, error });
    return "read_failed";
  }
  if (data?.demo_role !== "DEMO") return null;
  if (nextUsername !== undefined && nextUsername === data.username) return null;
  return "BK118";
}
