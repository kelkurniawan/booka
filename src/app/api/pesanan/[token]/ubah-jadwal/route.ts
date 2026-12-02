import { readBodyText } from "@/lib/http/read-body";
import { after, NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { customerManageErrorCode, customerManageErrorMessage } from "@/lib/booking/customer-manage";
import { mapPublicBookingError } from "@/lib/booking/errors";
import { notifyCustomerChange } from "@/lib/notify/dispatch";
import { createAdminClient } from "@/lib/supabase/admin";
import { requestVisitorLocale } from "@/i18n/detect";
import { localizeResponse } from "@/lib/visitor-errors";

const bodySchema = z.object({ startUtc: z.iso.datetime({ offset: true }) });

const MAX_BODY_BYTES = 4096;

/**
 * POST /api/pesanan/[token]/ubah-jadwal
 *
 * Pelanggan memindahkan jadwal sendiri. Tanpa sesi: token akses 48 hex adalah
 * kuncinya (tak tertebak, jadi itulah penjaga penyalahgunaan, sama seperti
 * rute /bayar). /api/* TIDAK dicakup matcher proxy. Seluruh aturan kebijakan,
 * kunci baris, dan filter merchant ada di RPC reschedule_booking, yang
 * mencari lewat access_token; token tidak pernah dikembalikan.
 */
export const POST = async (request: NextRequest, ctx: { params: Promise<{ token: string }> }) =>
  localizeResponse(await handleReschedule(request, ctx.params), requestVisitorLocale(request));

/** Isi POST; klien admin dan penjadwal tugas susulan disuntikkan supaya bisa diuji tanpa DB. */
export async function handleReschedule(
  request: Request,
  params: Promise<{ token: string }>,
  createClient: () => ReturnType<typeof createAdminClient> = createAdminClient,
  schedule: (task: () => unknown) => void = after,
) {
  const { token } = await params;
  if (!/^[0-9a-f]{48}$/.test(token)) {
    return NextResponse.json({ error: "Pesanan tidak ditemukan", code: "not_found" }, { status: 404 });
  }

  const invalid = () => NextResponse.json({ error: "Jadwal baru tidak valid", code: "invalid_body" }, { status: 400 });
  const text = await readBodyText(request, MAX_BODY_BYTES);
  if (text === null) return invalid();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // json tetap null -> ditolak schema
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) {
    return invalid();
  }

  const { data, error } = await createClient().rpc("reschedule_booking", {
    p_token: token,
    p_new_start: body.data.startUtc,
  });
  if (error) {
    if (error.code === "55P03") {
      // lock_timeout: kunci merchant tertahan saat ramai, mengulang aman.
      const busy = mapPublicBookingError(error.code);
      return NextResponse.json({ error: busy.mapped.message, code: busy.code }, { status: busy.mapped.status });
    }
    const message = customerManageErrorMessage(error.code);
    if (message !== customerManageErrorMessage(undefined)) {
      return NextResponse.json({ error: message, code: customerManageErrorCode(error.code) }, { status: 409 });
    }
    console.error("[api/pesanan/ubah-jadwal] RPC gagal", { code: error.code, message: error.message });
    return NextResponse.json({ error: message, code: "save_failed" }, { status: 500 });
  }

  const row = data?.[0];
  if (row) schedule(() => notifyCustomerChange(row.booking_id, { type: "RESCHEDULED", oldStart: row.old_start }));
  return NextResponse.json({ ok: true });
}
