import { NextResponse, type NextRequest } from "next/server";

import { extractClientIp, hashClientIp } from "@/lib/booking/rate-limit";
import {
  checkUsernameClaim,
  httpStatusFor,
  type UsernameCheckResult,
} from "@/lib/marketing/username-check";
import { createAdminClient } from "@/lib/supabase/admin";
import { requestVisitorLocale } from "@/i18n/detect";
import { localizeResponse } from "@/lib/visitor-errors";

type ClaimArgs = { p_username: string; p_ip_hash: string };
type ClaimRpcCall = (
  args: ClaimArgs,
) => PromiseLike<{ data: string | null; error: { code?: string } | null }>;

/**
 * GET /api/username-check?u=<slug> -- publik, tanpa sesi (matcher proxy tidak
 * mencakup /api/*). Admin client hanya untuk RPC ini; RPC tidak membaca data
 * milik merchant tertentu. Beban dijaga rate limit di dalam RPC.
 */
export const GET = async (request: NextRequest) =>
  localizeResponse(await handleUsernameCheck(request), requestVisitorLocale(request));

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
    // Penolakan batas laju datang sebagai nilai 'rate_limited' (429). Error RPC
    // (koneksi, PGRST, tabel batas laju gangguan) jadi 503 'error' tanpa
    // jawaban ketersediaan: tetap gagal tertutup, tidak dikira kehabisan kuota.
    if (error) {
      console.error("[api/username-check] RPC gagal", { code: error.code });
      throw new Error("rpc");
    }
    return data ?? "";
  });

  return NextResponse.json(result, {
    status: httpStatusFor(result.status),
    headers: { "Cache-Control": "no-store" },
  });
}
