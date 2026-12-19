import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

/**
 * Username merchant untuk sitemap. Akun demo (is_demo) dan halaman tanpa layanan aktif tidak
 * masuk: halaman kosong hanya menurunkan nilai situs di mesin pencari.
 */
export async function sitemapUsernames(supabase: SupabaseClient<Database>): Promise<string[]> {
  const { data, error } = await supabase
    .from("merchants")
    // Kolom di sini harus yang punya grant untuk anon.
    .select("username, services!inner(id)")
    .not("username", "is", null)
    .eq("is_demo", false)
    .eq("services.is_active", true)
    .limit(45000);
  if (error) throw error;
  return (data ?? []).flatMap((m) => (m.username ? [m.username] : []));
}
