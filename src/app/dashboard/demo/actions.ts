"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import * as owner from "@/lib/demo/owner";
import { seedDemoMerchant } from "@/lib/demo/seed";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/** Sesi dibaca `getUser()` (bukan getClaims): sesi yang dicabut langsung ditolak. */
async function deps(): Promise<owner.DemoOwnerDeps> {
  const supabase = await createClient();
  return {
    admin: createAdminClient(),
    sessionUserId: async () => (await supabase.auth.getUser()).data.user?.id ?? null,
    seed: seedDemoMerchant,
    verifyOtp: (tokenHash) => supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash }),
    signOutOthers: () => supabase.auth.signOut({ scope: "others" }),
  };
}

// Gagal juga di-revalidate: akun bisa setengah jadi, jadi status "Siap"/"Belum dibuat" harus ikut terbaru.
export async function createDemoAccount(sector: string): Promise<owner.DemoActionResult> {
  const result = await owner.createDemoAccount(await deps(), sector);
  revalidatePath(ROUTES.demoAccounts);
  return result;
}

export async function resetDemoAccount(sector: string): Promise<owner.DemoActionResult> {
  const result = await owner.resetDemoAccount(await deps(), sector);
  revalidatePath(ROUTES.demoAccounts);
  return result;
}

export async function enterDemoAccount(sector: string): Promise<owner.DemoActionResult> {
  const result = await owner.enterDemoAccount(await deps(), sector);
  if (!result.ok) return result;
  // Di luar try: redirect() melempar.
  redirect(ROUTES.dashboard);
}
