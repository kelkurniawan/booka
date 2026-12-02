import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { getAdapter } from "@/lib/payments";

import { handleOrderWebhook, type OrderWebhookDeps } from "./webhook";
import { parseOrderWebhook } from "./webhook-parse";

const REF = "ord_" + "a".repeat(32) + "_1";
const KEY = "server-key";

function midtrans(over: Record<string, unknown> = {}) {
  const body: Record<string, unknown> = {
    order_id: REF,
    status_code: "200",
    gross_amount: "93500.00",
    transaction_status: "settlement",
    payment_type: "bank_transfer",
    transaction_id: "trx-1",
    ...over,
  };
  body.signature_key ??= createHash("sha512")
    .update(`${body.order_id}${body.status_code}${body.gross_amount}${KEY}`)
    .digest("hex");
  return body;
}

test("parse: hanya referensi ord_, selebihnya jalur booking", () => {
  assert.equal(parseOrderWebhook("MIDTRANS", { order_id: "87878787-0000" }), null);
  assert.equal(parseOrderWebhook("XENDIT", { data: { reference_id: REF } }), null);
  assert.deepEqual(parseOrderWebhook("MIDTRANS", midtrans()), {
    reference: REF,
    paid: true,
    amount: 93500,
    channel: "bank_transfer",
    transactionId: "trx-1",
  });
});

test("parse: status yang belum lunas", () => {
  for (const over of [
    { transaction_status: "pending", status_code: "201" },
    { transaction_status: "settlement", status_code: "201" },
    { transaction_status: "capture", fraud_status: "challenge" },
    { transaction_status: "expire" },
  ]) {
    assert.equal(parseOrderWebhook("MIDTRANS", midtrans(over))?.paid, false, JSON.stringify(over));
  }
  const xendit = { external_id: REF, amount: 93500, id: "inv-1", payment_method: "EWALLET", payment_channel: "OVO" };
  assert.equal(parseOrderWebhook("XENDIT", { ...xendit, status: "EXPIRED" })?.paid, false);
  assert.deepEqual(parseOrderWebhook("XENDIT", { ...xendit, status: "PAID" }), {
    reference: REF,
    paid: true,
    amount: 93500,
    channel: "EWALLET OVO",
    transactionId: "inv-1",
  });
});

/** Jawaban API status gateway palsu; bawaan: Midtrans settlement Rp93.500 untuk REF. */
function gatewayFetch(response: { status: number; body: unknown } | "offline", calls: string[] = []) {
  return (async (url: string | URL | Request) => {
    calls.push(String(url));
    if (response === "offline") throw new TypeError("fetch failed");
    return new Response(JSON.stringify(response.body), { status: response.status });
  }) as typeof fetch;
}

const midtransStatus = (over: Record<string, unknown> = {}) => ({
  status: 200,
  body: {
    status_code: "200",
    transaction_status: "settlement",
    order_id: REF,
    gross_amount: "93500.00",
    transaction_id: "trx-api",
    ...over,
  },
});

function deps(over: Partial<OrderWebhookDeps> = {}) {
  const settled: unknown[][] = [];
  const value: OrderWebhookDeps = {
    findPayment: async () => ({ data: { id: "p1", merchant_id: "m1" }, error: null }),
    loadMerchantCredential: async () => ({ credential: KEY, webhookToken: "cb-token", environment: "SANDBOX" }) as never,
    isDemoMerchant: async () => false,
    getAdapter,
    settle: async (...args) => {
      settled.push(args);
      return { result: "PAID", error: null };
    },
    fetch: gatewayFetch(midtransStatus()),
    ...over,
  };
  return { value, settled };
}

const run = (d: OrderWebhookDeps, body = midtrans()) =>
  handleOrderWebhook("MIDTRANS", parseOrderWebhook("MIDTRANS", body)!, body, {}, d);

test("lunas dengan signature sah memanggil pelunasan sekali, id transaksi dari API", async () => {
  const calls: string[] = [];
  const d = deps({ fetch: gatewayFetch(midtransStatus(), calls) });
  assert.equal((await run(d.value)).status, 200);
  assert.deepEqual(d.settled, [["p1", 93500, "bank_transfer", "trx-api"]]);
  // Kredensial SANDBOX: host sandbox walau kunci tanpa SB-.
  assert.deepEqual(calls, [`https://api.sandbox.midtrans.com/v2/${REF}/status`]);
});

test("signature palsu: 401 tanpa pelunasan", async () => {
  const d = deps();
  assert.equal((await run(d.value, midtrans({ signature_key: "palsu" }))).status, 401);
  assert.equal(d.settled.length, 0);
});

test("callback token Xendit salah: 401", async () => {
  const d = deps();
  d.value.fetch = gatewayFetch({ status: 200, body: { id: "inv-1", external_id: REF, status: "PAID", amount: 93500 } });
  const body = { id: "inv-1", external_id: REF, amount: 93500, status: "PAID" };
  const event = parseOrderWebhook("XENDIT", body)!;
  assert.equal((await handleOrderWebhook("XENDIT", event, body, { "x-callback-token": "salah" }, d.value)).status, 401);
  assert.equal((await handleOrderWebhook("XENDIT", event, body, { "x-callback-token": "cb-token" }, d.value)).status, 200);
  assert.equal(d.settled.length, 1);
});

test("referensi tak dikenal dan status belum lunas: 200 tanpa pelunasan", async () => {
  const unknown = deps({ findPayment: async () => ({ data: null, error: null }) });
  assert.equal((await run(unknown.value)).status, 200);
  const pending = deps();
  assert.equal((await run(pending.value, midtrans({ transaction_status: "pending", status_code: "201" }))).status, 200);
  assert.equal(unknown.settled.length + pending.settled.length, 0);
});

test("nominal beda dibalas 200, gangguan database dibalas 500", async () => {
  const mismatch = deps({ settle: async () => ({ result: null, error: { code: "BK102", message: "x" } }) });
  assert.equal((await run(mismatch.value)).status, 200);
  const broken = deps({ settle: async () => ({ result: null, error: { code: "57014", message: "timeout" } }) });
  assert.equal((await run(broken.value)).status, 500);
  const lookup = deps({ findPayment: async () => ({ data: null, error: new Error("db") }) });
  assert.equal((await run(lookup.value)).status, 500);
});

test("verifikasi: notifikasi settlement tetapi API masih pending (tertinggal) -> 503 BK107 tanpa pelunasan", async () => {
  const d = deps({ fetch: gatewayFetch(midtransStatus({ status_code: "201", transaction_status: "pending" })) });
  const res = await run(d.value);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "BK107");
  assert.equal(d.settled.length, 0);
});

test("verifikasi: API bilang gagal (expire) atau lunas tanpa nominal", async () => {
  const failed = deps({ fetch: gatewayFetch(midtransStatus({ status_code: "407", transaction_status: "expire" })) });
  assert.equal((await run(failed.value)).status, 200);
  const noAmount = deps({ fetch: gatewayFetch(midtransStatus({ gross_amount: undefined })) });
  assert.equal((await run(noAmount.value)).status, 503);
  assert.equal(failed.settled.length + noAmount.settled.length, 0);
});

test("sandbox diblokir (produksi live-only): 200 tanpa verifikasi dan tanpa pelunasan", async (t) => {
  const saved = { VERCEL_ENV: process.env.VERCEL_ENV, ALLOW: process.env.ALLOW_SANDBOX_PAYMENTS };
  t.after(() => {
    process.env.VERCEL_ENV = saved.VERCEL_ENV;
    process.env.ALLOW_SANDBOX_PAYMENTS = saved.ALLOW;
    if (saved.VERCEL_ENV === undefined) delete process.env.VERCEL_ENV;
    if (saved.ALLOW === undefined) delete process.env.ALLOW_SANDBOX_PAYMENTS;
  });
  process.env.VERCEL_ENV = "production";
  delete process.env.ALLOW_SANDBOX_PAYMENTS;
  const warnings: string[] = [];
  const warn = t.mock.method(console, "warn", (...args: unknown[]) => warnings.push(String(args[0])));
  t.after(() => warn.mock.restore());

  const calls: string[] = [];
  const d = deps({ fetch: gatewayFetch(midtransStatus(), calls) });
  assert.equal((await run(d.value)).status, 200);
  assert.equal(d.settled.length, 0);
  assert.equal(calls.length, 0);
  assert.ok(warnings.some((w) => w.includes("BK108")));
});

test("sandbox di produksi: merchant demo diverifikasi dan dilunasi, merchant biasa tetap diabaikan", async (t) => {
  const saved = { VERCEL_ENV: process.env.VERCEL_ENV, ALLOW: process.env.ALLOW_SANDBOX_PAYMENTS };
  t.after(() => {
    if (saved.VERCEL_ENV === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = saved.VERCEL_ENV;
    if (saved.ALLOW === undefined) delete process.env.ALLOW_SANDBOX_PAYMENTS; else process.env.ALLOW_SANDBOX_PAYMENTS = saved.ALLOW;
  });
  process.env.VERCEL_ENV = "production";
  delete process.env.ALLOW_SANDBOX_PAYMENTS;
  t.mock.method(console, "warn", () => {});

  const demo = deps({ isDemoMerchant: async (id) => id === "m1" });
  assert.equal((await run(demo.value)).status, 200);
  assert.equal(demo.settled.length, 1);

  const regular = deps({ isDemoMerchant: async () => false });
  assert.equal((await run(regular.value)).status, 200);
  assert.equal(regular.settled.length, 0);

  // Kredensial PRODUCTION: tidak ada pencarian demo_role.
  const lookups: string[] = [];
  const live = deps({
    loadMerchantCredential: async () => ({ credential: KEY, webhookToken: "cb-token", environment: "PRODUCTION" }) as never,
    isDemoMerchant: async (id) => (lookups.push(id), false),
  });
  assert.equal((await run(live.value)).status, 200);
  assert.deepEqual(lookups, []);
});

test("verifikasi: API gateway gagal -> 503 BK107 tanpa pelunasan", async () => {
  for (const response of [{ status: 500, body: {} }, "offline"] as const) {
    const d = deps({ fetch: gatewayFetch(response) });
    const res = await run(d.value);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, "BK107");
    assert.equal(d.settled.length, 0);
  }
});

test("verifikasi: pelunasan memakai nominal dari API, bukan dari notifikasi", async () => {
  const d = deps({ fetch: gatewayFetch(midtransStatus({ gross_amount: "90000.00" })) });
  assert.equal((await run(d.value)).status, 200);
  // settle_order_payment yang menolak nominal beda (BK102).
  assert.deepEqual(d.settled, [["p1", 90000, "bank_transfer", "trx-api"]]);
});

test("verifikasi Xendit: invoice belum dibayar atau milik referensi lain -> tanpa pelunasan", async () => {
  const calls: string[] = [];
  const body = { id: "inv-1", external_id: REF, amount: 93500, status: "PAID" };
  const event = parseOrderWebhook("XENDIT", body)!;
  const headers = { "x-callback-token": "cb-token" };
  for (const [invoice, status] of [
    // PENDING: API tertinggal dari notifikasi, diulang (BK107).
    [{ id: "inv-1", external_id: REF, status: "PENDING", amount: 93500 }, 503],
    [{ id: "inv-1", external_id: "ord_lain_1", status: "PAID", amount: 93500 }, 200],
  ] as const) {
    const d = deps({ fetch: gatewayFetch({ status: 200, body: invoice }, calls) });
    assert.equal((await handleOrderWebhook("XENDIT", event, body, headers, d.value)).status, status);
    assert.equal(d.settled.length, 0);
  }
  assert.deepEqual(calls, ["https://api.xendit.co/v2/invoices/inv-1", "https://api.xendit.co/v2/invoices/inv-1"]);
});
