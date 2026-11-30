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

function deps(over: Partial<OrderWebhookDeps> = {}) {
  const settled: unknown[][] = [];
  const value: OrderWebhookDeps = {
    findPayment: async () => ({ data: { id: "p1", merchant_id: "m1" }, error: null }),
    loadMerchantCredential: async () => ({ credential: KEY, webhookToken: "cb-token", environment: "SANDBOX" }) as never,
    getAdapter,
    settle: async (...args) => {
      settled.push(args);
      return { result: "PAID", error: null };
    },
    ...over,
  };
  return { value, settled };
}

const run = (d: OrderWebhookDeps, body = midtrans()) =>
  handleOrderWebhook("MIDTRANS", parseOrderWebhook("MIDTRANS", body)!, body, {}, d);

test("lunas dengan signature sah memanggil pelunasan sekali", async () => {
  const d = deps();
  assert.equal((await run(d.value)).status, 200);
  assert.deepEqual(d.settled, [["p1", 93500, "bank_transfer", "trx-1"]]);
});

test("signature palsu: 401 tanpa pelunasan", async () => {
  const d = deps();
  assert.equal((await run(d.value, midtrans({ signature_key: "palsu" }))).status, 401);
  assert.equal(d.settled.length, 0);
});

test("callback token Xendit salah: 401", async () => {
  const d = deps();
  const body = { external_id: REF, amount: 93500, status: "PAID" };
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
