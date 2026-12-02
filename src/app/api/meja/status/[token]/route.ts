import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { readBodyText } from "@/lib/http/read-body";
import { startOrderCheckout } from "@/lib/orders/checkout";
import { mapOrderError } from "@/lib/orders/errors";
import { expireOrderCheckouts } from "@/lib/orders/expire-checkouts";
import { ORDER_TOKEN } from "@/lib/orders/guest";
import { createAdminClient } from "@/lib/supabase/admin";
import { orderActionSchema } from "@/lib/validations/table-order";
import { requestVisitorLocale } from "@/i18n/detect";
import { localizeResponse } from "@/lib/visitor-errors";

const reply = (code: string) => {
  const { code: error, status, message } = mapOrderError(code);
  return NextResponse.json({ error, message }, { status });
};

/** POST /api/meja/status/[token]: batal, pindah ke kasir, atau bayar online. Token adalah kuncinya. */
async function post(
  request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!ORDER_TOKEN.test(token)) return reply("BK099");

  let json: unknown = null;
  try {
    json = JSON.parse((await readBodyText(request, 256)) ?? "null");
  } catch {
    // ditolak schema
  }
  const parsed = orderActionSchema.safeParse(json);
  if (!parsed.success) return reply("BK092");

  if (parsed.data.action === "pay") {
    const result = await startOrderCheckout(token);
    return result.ok
      ? NextResponse.json({ url: result.url })
      : NextResponse.json({ error: result.code, message: result.message }, { status: result.status });
  }

  const admin = createAdminClient();
  const { data: order } = await admin.from("orders").select("id, merchant_id").eq("access_token", token).maybeSingle();
  if (!order) return reply("BK099");
  const error = await expireOrderCheckouts(admin, order.merchant_id, order.id, () =>
    parsed.data.action === "cancel"
      ? admin.rpc("cancel_order_by_guest", { p_token: token })
      : admin.rpc("switch_order_payment", { p_token: token, p_method: "CASHIER" }),
  );
  if (error) {
    if (!error.code?.startsWith("BK")) console.error("[api/meja/status] RPC gagal", { code: error.code });
    return reply(error.code ?? "");
  }
  return NextResponse.json({ ok: true });
}

/** Pesan galat dalam bahasa pengunjung (cookie, lalu Accept-Language). */
export const POST = async (request: NextRequest, ctx: { params: Promise<{ token: string }> }) =>
  localizeResponse(await post(request, ctx), requestVisitorLocale(request));
