// "server-only" lewat midtrans.ts: jalankan dengan --conditions=react-server.
import assert from "node:assert/strict";
import { before, test } from "node:test";

import type * as Verify from "./verify-payment";

let verify: typeof Verify;
before(async () => {
  verify = await import("./verify-payment");
});

type Call = { url: string; init: RequestInit | undefined };

/** fetch palsu: membalas JSON tetap dan mencatat URL serta header. */
function fakeFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { impl, calls };
}

const midtransStatus = (over: Record<string, unknown> = {}) => ({
  status_code: "200",
  transaction_status: "settlement",
  order_id: "booking-1",
  gross_amount: "100000.00",
  transaction_id: "trx-api",
  ...over,
});

test("Midtrans settlement + 200 -> PAID, jumlah bulat rupiah dari gross_amount", async () => {
  const f = fakeFetch(200, midtransStatus());
  assert.deepEqual(await verify.verifyMidtransPayment("booking-1", "Mid-server-abc", f.impl), {
    status: "PAID",
    amount: 100000,
    reference: "booking-1",
    transactionId: "trx-api",
  });
  assert.equal(f.calls[0].url, "https://api.midtrans.com/v2/booking-1/status");
  const auth = new Headers(f.calls[0].init?.headers).get("authorization");
  assert.equal(auth, `Basic ${Buffer.from("Mid-server-abc:").toString("base64")}`);
  assert.ok(f.calls[0].init?.signal, "fetch wajib punya timeout");
});

test("Midtrans: kunci SB- memakai host sandbox", async () => {
  const f = fakeFetch(200, midtransStatus());
  await verify.verifyMidtransPayment("booking-1", "SB-Mid-server-abc", f.impl);
  assert.equal(f.calls[0].url, "https://api.sandbox.midtrans.com/v2/booking-1/status");
});

test("Midtrans: environment koneksi menang atas prefiks kunci", async () => {
  const sandbox = fakeFetch(200, midtransStatus());
  await verify.verifyMidtransPayment("booking-1", "Mid-server-abc", sandbox.impl, "SANDBOX");
  assert.equal(sandbox.calls[0].url, "https://api.sandbox.midtrans.com/v2/booking-1/status");
  const production = fakeFetch(200, midtransStatus());
  await verify.verifyMidtransPayment("booking-1", "SB-Mid-server-abc", production.impl, "PRODUCTION");
  assert.equal(production.calls[0].url, "https://api.midtrans.com/v2/booking-1/status");
});

test("Midtrans pending -> PENDING", async () => {
  const f = fakeFetch(200, midtransStatus({ status_code: "201", transaction_status: "pending" }));
  assert.equal((await verify.verifyMidtransPayment("booking-1", "k", f.impl)).status, "PENDING");
});

test("Midtrans capture + fraud_status challenge -> bukan PAID", async () => {
  const f = fakeFetch(200, midtransStatus({ transaction_status: "capture", fraud_status: "challenge" }));
  assert.notEqual((await verify.verifyMidtransPayment("booking-1", "k", f.impl)).status, "PAID");
});

test("Midtrans capture + accept -> PAID; settlement dengan status_code bukan 200 -> bukan PAID", async () => {
  const ok = fakeFetch(200, midtransStatus({ transaction_status: "capture", fraud_status: "accept" }));
  assert.equal((await verify.verifyMidtransPayment("booking-1", "k", ok.impl)).status, "PAID");
  const odd = fakeFetch(200, midtransStatus({ status_code: "201" }));
  assert.notEqual((await verify.verifyMidtransPayment("booking-1", "k", odd.impl)).status, "PAID");
});

test("Midtrans transaksi tidak ada (404) -> FAILED, bukan galat", async () => {
  const http = fakeFetch(404, { status_code: "404", status_message: "Transaction doesn't exist." });
  assert.equal((await verify.verifyMidtransPayment("booking-1", "k", http.impl)).status, "FAILED");
  const body = fakeFetch(200, { status_code: "404", status_message: "Transaction doesn't exist." });
  assert.equal((await verify.verifyMidtransPayment("booking-1", "k", body.impl)).status, "FAILED");
});

test("Midtrans HTTP 500, status_code 5xx, atau jaringan gagal -> PaymentUnverifiableError (BK107)", async () => {
  const http500 = fakeFetch(500, { status_message: "down" });
  await assert.rejects(verify.verifyMidtransPayment("booking-1", "k", http500.impl), (e: unknown) => {
    assert.ok(e instanceof verify.PaymentUnverifiableError);
    assert.equal(e.code, "BK107");
    return true;
  });
  const body5xx = fakeFetch(200, { status_code: "505", status_message: "unable" });
  await assert.rejects(verify.verifyMidtransPayment("booking-1", "k", body5xx.impl), verify.PaymentUnverifiableError);
  const offline = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  await assert.rejects(verify.verifyMidtransPayment("booking-1", "k", offline), verify.PaymentUnverifiableError);
});

test("Xendit QR dibayar -> PAID dengan jumlah dan reference_id", async () => {
  const f = fakeFetch(200, {
    has_more: false,
    data: [{ id: "qrpy_1", amount: 10000.4, status: "SUCCEEDED", qr_id: "qr_1", reference_id: "booking-1" }],
  });
  assert.deepEqual(await verify.verifyXenditPayment({ kind: "qr", id: "qr_1" }, "xnd_production_k", f.impl), {
    status: "PAID",
    amount: 10000,
    reference: "booking-1",
    transactionId: "qrpy_1",
  });
  assert.equal(f.calls[0].url, "https://api.xendit.co/qr_codes/qr_1/payments");
  assert.equal(new Headers(f.calls[0].init?.headers).get("api-version"), "2022-07-31");
  assert.ok(f.calls[0].init?.signal);
});

test("Xendit QR belum dibayar -> PENDING; QR tidak ada -> FAILED", async () => {
  const empty = fakeFetch(200, { has_more: false, data: [] });
  assert.equal((await verify.verifyXenditPayment({ kind: "qr", id: "qr_1" }, "k", empty.impl)).status, "PENDING");
  const missing = fakeFetch(404, { error_code: "DATA_NOT_FOUND" });
  assert.equal((await verify.verifyXenditPayment({ kind: "qr", id: "qr_1" }, "k", missing.impl)).status, "FAILED");
});

test("Xendit invoice PAID/SETTLED -> PAID; PENDING -> PENDING; EXPIRED -> FAILED", async () => {
  for (const [status, expected] of [
    ["PAID", "PAID"],
    ["SETTLED", "PAID"],
    ["PENDING", "PENDING"],
    ["EXPIRED", "FAILED"],
  ] as const) {
    const f = fakeFetch(200, { id: "inv-1", external_id: "ord_x_1", status, amount: 93500 });
    const got = await verify.verifyXenditPayment({ kind: "invoice", id: "inv-1" }, "k", f.impl);
    assert.deepEqual(got, { status: expected, amount: 93500, reference: "ord_x_1", transactionId: "inv-1" });
    assert.equal(f.calls[0].url, "https://api.xendit.co/v2/invoices/inv-1");
  }
});

test("id kosong atau berkarakter jalur: tidak pernah dikirim ke gateway, BK107 (payload tidak terbaca)", async () => {
  for (const id of ["", "..", "qr_1/../x", "a?b=c"]) {
    const f = fakeFetch(200, { data: [] });
    await assert.rejects(verify.verifyXenditPayment({ kind: "qr", id }, "k", f.impl), verify.PaymentUnverifiableError, id);
    await assert.rejects(verify.verifyMidtransPayment(id, "k", f.impl), verify.PaymentUnverifiableError, id);
    assert.equal(f.calls.length, 0, id);
  }
});

test("Xendit HTTP 503 atau jaringan gagal -> PaymentUnverifiableError", async () => {
  const f = fakeFetch(503, { error_code: "SERVER_ERROR" });
  await assert.rejects(verify.verifyXenditPayment({ kind: "invoice", id: "inv-1" }, "k", f.impl), verify.PaymentUnverifiableError);
  const offline = (async () => {
    throw new DOMException("timeout", "TimeoutError");
  }) as typeof fetch;
  await assert.rejects(verify.verifyXenditPayment({ kind: "qr", id: "qr_1" }, "k", offline), verify.PaymentUnverifiableError);
});

test("lunas tanpa nominal atau nominal bukan angka -> PaymentUnverifiableError (BK107), bukan BK106", async () => {
  for (const gross_amount of [undefined, "", "abc", null]) {
    const f = fakeFetch(200, midtransStatus({ gross_amount }));
    await assert.rejects(verify.verifyMidtransPayment("booking-1", "k", f.impl), verify.PaymentUnverifiableError, String(gross_amount));
  }
  for (const amount of [undefined, "", "abc", null]) {
    const qr = fakeFetch(200, { data: [{ id: "qrpy_1", amount, status: "SUCCEEDED", reference_id: "booking-1" }] });
    await assert.rejects(verify.verifyXenditPayment({ kind: "qr", id: "qr_1" }, "k", qr.impl), verify.PaymentUnverifiableError);
    const invoice = fakeFetch(200, { id: "inv-1", external_id: "ord_x_1", status: "PAID", amount });
    await assert.rejects(verify.verifyXenditPayment({ kind: "invoice", id: "inv-1" }, "k", invoice.impl), verify.PaymentUnverifiableError);
  }
  // Belum lunas tanpa nominal tetap jawaban biasa, bukan galat.
  const pending = fakeFetch(200, midtransStatus({ transaction_status: "pending", status_code: "201", gross_amount: undefined }));
  assert.equal((await verify.verifyMidtransPayment("booking-1", "k", pending.impl)).status, "PENDING");
});

const prBody = (over: Record<string, unknown> = {}) => ({
  payment_request_id: "pr-1", reference_id: "bkp_abc_1", status: "SUCCEEDED", request_amount: 44000, ...over,
});

test("Xendit payment_request SUCCEEDED -> PAID dengan nominal", async () => {
  const f = fakeFetch(200, prBody());
  assert.deepEqual(await verify.verifyXenditPayment({ kind: "payment_request", id: "pr-1" }, "xnd_k", f.impl), {
    status: "PAID", amount: 44000, reference: "bkp_abc_1", transactionId: "pr-1",
  });
  assert.equal(f.calls[0].url, "https://api.xendit.co/v3/payment_requests/pr-1");
  assert.equal(new Headers(f.calls[0].init?.headers).get("api-version"), "2024-11-11");
});

test("Xendit payment_request REQUIRES_ACTION -> PENDING; EXPIRED -> FAILED; 404 -> FAILED", async () => {
  const pending = await verify.verifyXenditPayment({ kind: "payment_request", id: "pr-1" }, "k", fakeFetch(200, prBody({ status: "REQUIRES_ACTION" })).impl);
  assert.equal(pending.status, "PENDING");
  const expired = await verify.verifyXenditPayment({ kind: "payment_request", id: "pr-1" }, "k", fakeFetch(200, prBody({ status: "EXPIRED" })).impl);
  assert.equal(expired.status, "FAILED");
  const missing = await verify.verifyXenditPayment({ kind: "payment_request", id: "pr-1" }, "k", fakeFetch(404, {}).impl);
  assert.equal(missing.status, "FAILED");
});

test("Xendit payment_request SUCCEEDED tanpa nominal -> BK107", async () => {
  await assert.rejects(
    verify.verifyXenditPayment({ kind: "payment_request", id: "pr-1" }, "k", fakeFetch(200, prBody({ request_amount: undefined })).impl),
    (e: Error & { code?: string }) => e.code === "BK107",
  );
});
