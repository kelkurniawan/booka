import { NextResponse, type NextRequest } from "next/server";

import { extractClientIp, hashClientIp } from "@/lib/booking/rate-limit";
import {
  checkUsernameClaim,
  httpStatusFor,
  type UsernameCheckResult,
} from "@/lib/marketing/username-check";
import { createAdminClient } from "@/lib/supabase/admin";

type ClaimArgs = { p_username: string; p_ip_hash: string };
type ClaimRpcCall = (
  args: ClaimArgs,
) => PromiseLike<{ data: string | null; error: { code?: string } | null }>;

/**
 * GET /api/username-check?u=<slug> -- publik, tanpa sesi (matcher proxy tidak
 * mencakup /api/*). Admin client hanya untuk RPC ini; RPC tidak membaca data
 * milik merchant tertentu. Beban dijaga rate limit di dalam RPC.
 */
export const GET = (request: NextRequest) => handleUsernameCheck(request);

/** Isi GET; RPC disuntikkan supaya bisa diuji tanpa DB. */
export async function handleUsernameCheck(
  request: Request,
  claimRpc: ClaimRpcCall = (args) => createAdminClient().rpc("check_username_claim", args),
): Promise<NextResponse<UsernameCheckResult>> {
  // Batas ukuran masukan sebelum validasi (username paling panjang 30).
  const raw = (new URL(request.url).searchParams.get("u") ?? "").slice(0, 64);

  const result = await checkUsernameClaim(raw, async (username) => {
    const ip = extractClientIp(request.headers);
    // IP kosong dikirim kosong (bukan hash) supaya RPC membiarkannya lewat.
    const { data, error } = await claimRpc({
      p_username: username,
      p_ip_hash: ip ? hashClientIp(ip) : "",
    });
    if (error) {
      // Batas laju ada di dalam RPC ini, jadi error = gagal tertutup (L4):
      // tanpa batas, endpoint ini jadi alat menyisir username tanpa henti.
      console.error("[api/username-check] RPC gagal, menolak (fail-closed)", { code: error.code });
      return "rate_limited";
    }
    return data ?? "";
  });

  return NextResponse.json(result, {
    status: httpStatusFor(result.status),
    headers: { "Cache-Control": "no-store" },
  });
}
