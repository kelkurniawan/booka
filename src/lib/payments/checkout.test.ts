import assert from "node:assert/strict";
import test from "node:test";

import { ChargeRejectedError } from "./errors";
import { midtransAdapter } from "./midtrans";
import { xenditAdapter } from "./xendit";

const params = {
  reference: "ord_abc_1",
  amount: 93500,
  environment: "SANDBOX" as const,
  credential: "key",
  description: "Pesanan A001, Meja 1",
  returnUrl: "https://marky.test/meja/status/t",
  expiresInSeconds: 1795,
};

async function withFetch<T>(response: Response, run: () => Promise<T>) {
  const original = globalThis.fetch;
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init.body)) });
    return response;
  }) as typeof fetch;
  try {
    return { result: await run(), calls };
  } finally {
    globalThis.fetch = original;
  }
}

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status });

test("Midtrans Snap: URL sandbox, kedaluwarsa menit, redirect_url", async () => {
  const { result, calls } = await withFetch(json({ token: "tk", redirect_url: "https://snap/x" }, 201), () =>
    midtransAdapter.createCheckout(params),
  );
  assert.deepEqual(result, { checkoutUrl: "https://snap/x", transactionId: null });
  assert.equal(calls[0].url, "https://app.sandbox.midtrans.com/snap/v1/transactions");
  // F3: menit dibulatkan ke bawah (1795 dtk -> 29).
  assert.deepEqual(calls[0].body.expiry, { unit: "minutes", duration: 29 });
  assert.deepEqual(calls[0].body.transaction_details, { order_id: "ord_abc_1", gross_amount: 93500 });
});

test("Midtrans Snap ditolak menjadi ChargeRejectedError", async () => {
  await assert.rejects(
    withFetch(json({ error_messages: ["Access denied"] }, 401), () => midtransAdapter.createCheckout(params)),
    ChargeRejectedError,
  );
});

test("Xendit invoice: external_id, durasi detik, invoice_url", async () => {
  const { result, calls } = await withFetch(json({ id: "inv-1", invoice_url: "https://xendit/x" }, 200), () =>
    xenditAdapter.createCheckout(params),
  );
  assert.deepEqual(result, { checkoutUrl: "https://xendit/x", transactionId: "inv-1" });
  assert.equal(calls[0].url, "https://api.xendit.co/v2/invoices");
  assert.equal(calls[0].body.external_id, "ord_abc_1");
  assert.equal(calls[0].body.invoice_duration, 1795);
});

test("Xendit ditolak menjadi ChargeRejectedError", async () => {
  await assert.rejects(
    withFetch(json({ error_code: "INVALID_API_KEY", message: "x" }, 401), () => xenditAdapter.createCheckout(params)),
    ChargeRejectedError,
  );
});
