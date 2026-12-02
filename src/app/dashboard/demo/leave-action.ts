"use server";

import { redirect } from "next/navigation";

import { leaveDemo } from "@/lib/demo/leave";
import { createClient } from "@/lib/supabase/server";

/** Hanya keluar; tidak pernah membuat sesi (lihat lib/demo/leave.ts). */
export async function leaveDemoAccount(): Promise<never> {
  const supabase = await createClient();
  return leaveDemo({ signOut: () => supabase.auth.signOut(), redirect });
}
