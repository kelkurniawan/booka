import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { requestVisitorLocale } from "@/i18n/detect";
import { isVisitorLocale, type VisitorLocale } from "@/i18n/locales";
import { extractClientIp, hashClientIp, rateLimitAllows } from "@/lib/booking/rate-limit";
import { readBodyText } from "@/lib/http/read-body";
import { mapOrderError } from "@/lib/orders/errors";
import { QR_TOKEN } from "@/lib/orders/guest";
import { createAdminClient } from "@/lib/supabase/admin";
import { placeOrderSchema } from "@/lib/validations/table-order";
import { localizeResponse } from "@/lib/visitor-errors";
import type { Database } from "@/types/database";

const MAX_BODY_BYTES = 8192;

type CreateArgs = Database["public"]["Functions"]["create_table_order"]["Args"];

/** Seam test: route.test.ts menyuntik versi palsu, tanpa DB. */
export type PlaceOrderDeps = {
  tableMerchant: (qrToken: string) => Promise<string | null>;
  allowed: (ipHash: string, merchantId: string) => Promise<boolean>;
  create: (args: CreateArgs) => Promise<{ token: string | null; error: { code?: string; message: string } | null }>;
};

const defaultDeps = (): PlaceOrderDeps => {
  const admin = createAdminClient();
  return {
    async tableMerchant(qrToken) {
      const { data, error } = await admin.from("dining_tables").select("merchant_id").eq("qr_token", qrToken).maybeSingle();
      if (error) throw error;
      return data?.merchant_id ?? null;
    },
    async allowed(ipHash, merchantId) {
      const result = await admin.rpc("check_table_order_rate_limit", {
        p_ip_hash: ipHash,
        p_merchant_id: merchantId,
      });
      // Fail-open: batas 5 pesanan belum lunas per meja tetap ditegakkan database.
      return rateLimitAllows(result, "allow", { route: "api/meja" });
    },
    async create(args) {
      const { data, error } = await admin.rpc("create_table_order", args);
      return { token: data?.[0]?.access_token ?? null, error };
    },
  };
};

const reply = (code: string) => {
  const { code: error, status, message } = mapOrderError(code);
  return NextResponse.json({ error, message }, { status });
};

/**
 * Pesan galat mengikuti bahasa pengunjung (`locale` body, lalu cookie dan Accept-Language dari
 * `headers`); `p_locale` hanya dari body, nilai selain id/en menjadi null.
 */
export async function handlePlaceOrder(
  qrToken: string,
  body: unknown,
  ipHash: string,
  deps: PlaceOrderDeps,
  headers: Headers = new Headers(),
): Promise<NextResponse> {
  const bodyLocale = (body as { locale?: unknown } | null)?.locale;
  const response = await placeOrder(qrToken, body, ipHash, deps, isVisitorLocale(bodyLocale) ? bodyLocale : null);
  return localizeResponse(response, requestVisitorLocale({ headers }, bodyLocale));
}

async function placeOrder(
  qrToken: string,
  body: unknown,
  ipHash: string,
  deps: PlaceOrderDeps,
  locale: VisitorLocale | null,
): Promise<NextResponse> {
  if (!QR_TOKEN.test(qrToken)) return reply("BK099");
  const parsed = placeOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "BK092", message: parsed.error.issues[0].message }, { status: 422 });
  }
  const v = parsed.data;

  const merchantId = await deps.tableMerchant(qrToken);
  if (!merchantId) return reply("BK099");
  if (!(await deps.allowed(ipHash, merchantId))) {
    return NextResponse.json(
      { error: "RATE_LIMITED", message: "Terlalu banyak pesanan dari jaringan ini. Tunggu beberapa menit." },
      { status: 429 },
    );
  }

  const { token, error } = await deps.create({
    p_qr_token: qrToken,
    p_key: v.key,
    p_items: v.items,
    p_customer_name: v.customerName,
    p_note: v.note,
    p_method: v.method,
    p_expected_total: v.expectedTotal,
    p_locale: locale,
  });
  if (error || !token) {
    if (!error?.code?.startsWith("BK")) {
      console.error("[api/meja] create_table_order gagal", { merchantId, code: error?.code, message: error?.message });
    }
    return reply(error?.code ?? "");
  }
  return NextResponse.json({ token }, { status: 201 });
}

/** POST /api/meja/[qr]/pesan. /api/* tidak dicakup matcher proxy; token QR adalah kuncinya. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ qr: string }> }) {
  const { qr } = await params;
  const text = await readBodyText(request, MAX_BODY_BYTES);
  let json: unknown = null;
  try {
    json = text === null ? null : JSON.parse(text);
  } catch {
    // json tetap null -> ditolak schema
  }
  try {
    return await handlePlaceOrder(qr, json, hashClientIp(extractClientIp(request.headers)), defaultDeps(), request.headers);
  } catch (error) {
    console.error("[api/meja] gagal memproses pesanan", { error });
    return localizeResponse(reply(""), requestVisitorLocale(request, (json as { locale?: unknown } | null)?.locale));
  }
}
