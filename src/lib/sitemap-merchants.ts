import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

/** Username merchant untuk sitemap. Akun demo (is_demo) tidak pernah masuk. */
export async function sitemapUsernames(supabase: SupabaseClient<Database>): Promise<string[]> {
  const { data, error } = await supabase
    .from("merchants")
    // Hanya `username` dan `is_demo`: anon tidak punya grant atas kolom lain.
    .select("username")
    .not("username", "is", null)
    .eq("is_demo", false)
    .limit(45000);
  if (error) throw error;
  return (data ?? []).flatMap((m) => (m.username ? [m.username] : []));
}
