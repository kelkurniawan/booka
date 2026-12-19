import type { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type Client = Pick<Awaited<ReturnType<typeof createClient>>, "from">;
type ProfilePatch = Omit<Database["public"]["Tables"]["merchant_profiles"]["Update"], "merchant_id">;

/**
 * Ubah baris profil merchant, atau buat bila belum ada.
 *
 * Bukan `upsert`: PostgREST ikut menulis `merchant_id` di DO UPDATE, sedangkan
 * `authenticated` tidak punya hak UPDATE di kolom kunci itu, jadi upsert selalu
 * gagal 42501, juga saat barisnya belum ada.
 */
export async function writeProfile(supabase: Client, merchantId: string, patch: ProfilePatch) {
  const { data, error } = await supabase
    .from("merchant_profiles")
    .update(patch)
    .eq("merchant_id", merchantId)
    .select("merchant_id")
    .maybeSingle();
  if (error || data) return error;
  return (await supabase.from("merchant_profiles").insert({ merchant_id: merchantId, ...patch })).error;
}
