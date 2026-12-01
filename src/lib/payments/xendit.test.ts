// Test unit untuk src/lib/payments/xendit.ts.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import type { ChargeRejectedError as ChargeRejectedErrorType } from "./errors";
import type { PaymentProviderAdapter } from "./types";

let getXenditBaseUrl: (environment: "SANDBOX" | "PRODUCTION") => string;
let xenditExpiresAt: typeof import("./xendit").xenditExpiresAt;
let xenditAdapter: PaymentProviderAdapter;
let ChargeRejectedError: typeof ChargeRejectedErrorType;

before(async () => {
  ({ getXenditBaseUrl, xenditAdapter, xenditExpiresAt } = await import("./xendit"));
  ({ ChargeRejectedError } = await import("./errors"));
});

test("getXenditBaseUrl: SANDBOX -> api.xendit.co (tidak ada base URL sandbox terpisah)", () => {
  assert.equal(getXenditBaseUrl("SANDBOX"), "https://api.xendit.co");
});

test("getXenditBaseUrl: PRODUCTION -> URL yang sama persis dengan SANDBOX", () => {
  // Beda dengan Midtrans: environment Xendit ditentukan lewat prefiks Secret
  // Key (xnd_development_ vs xnd_production_), bukan lewat URL.
  assert.equal(getXenditBaseUrl("PRODUCTION"), getXenditBaseUrl("SANDBOX"));
});

test("verifyWebhookSignature: x-callback-token yang cocok diterima", () => {
  const result = xenditAdapter.verifyWebhookSignature({
    body: {},
    headers: { "x-callback-token": "token-rahasia-webhook" },
    credential: "secret-key-tidak-relevan",
    webhookToken: "token-rahasia-webhook",
  });

  assert.equal(result, true);
});

test("verifyWebhookSignature: x-callback-token yang tidak cocok ditolak", () => {
  const result = xenditAdapter.verifyWebhookSignature({
    body: {},
    headers: { "x-callback-token": "token-palsu" },
    credential: "secret-key-tidak-relevan",
    webhookToken: "token-rahasia-webhook",
  });

  assert.equal(result, false);
});

test("verifyWebhookSignature: header x-callback-token hilang ditolak, bukan throw", () => {
  assert.doesNotThrow(() => {
    const result = xenditAdapter.verifyWebhookSignature({
      body: {},
      headers: {},
      credential: "secret-key-tidak-relevan",
      webhookToken: "token-rahasia-webhook",
    });
    assert.equal(result, false);
  });
});

test("verifyWebhookSignature: webhookToken belum diisi (null) ditolak, bukan jatuh balik ke Secret Key", () => {
  assert.doesNotThrow(() => {
    const result = xenditAdapter.verifyWebhookSignature({
      body: {},
      headers: { "x-callback-token": "secret-key-tidak-relevan" },
      credential: "secret-key-tidak-relevan",
      webhookToken: null,
    });
    // credential (Secret Key) SENGAJA sama persis dengan header di atas --
    // ini menegaskan tidak ada jatuh balik diam-diam ke Secret Key saat
    // webhookToken belum diisi merchant.
    assert.equal(result, false);
  });
});

test("verifyWebhookSignature: panjang token beda ditolak, bukan throw (timingSafeEqual butuh panjang sama)", () => {
  assert.doesNotThrow(() => {
    const result = xenditAdapter.verifyWebhookSignature({
      body: {},
      headers: { "x-callback-token": "pendek" },
      credential: "secret-key-tidak-relevan",
      webhookToken: "token-rahasia-webhook-yang-jauh-lebih-panjang",
    });
    assert.equal(result, false);
  });
});

// --- createQrisCharge: fetch di-mock. ---

type FetchArgs = { url: string; init: RequestInit };
let originalFetch: typeof fetch;
let lastCall: FetchArgs | null = null;

before(() => {
  originalFetch = global.fetch;
});

after(() => {
  global.fetch = originalFetch;
});

// Batas bayar booking (bookings.expires_at) dalam format PostgREST.
// Format PostgREST dengan mikrodetik, 15 menit dari sekarang.
const HOLD_UNTIL = new Date(Date.now() + 15 * 60_000).toISOString().replace("Z", "456+00:00");

function mockFetchOnce(status: number, jsonBody: unknown) {
  global.fetch = (async (url: string | URL, init?: RequestInit) => {
    lastCall = { url: String(url), init: init ?? {} };
    return new Response(JSON.stringify(jsonBody), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

test("createQrisCharge: memanggil /qr_codes dengan channel_code QRIS dan Basic auth dari secret key", async () => {
  mockFetchOnce(200, {
    id: "qr-1",
    reference_id: "booking-456",
    qr_string: "00020101...xendit-qr-payload",
    expires_at: "2026-08-01T10:00:00.000Z",
  });

  const charge = await xenditAdapter.createQrisCharge({
    orderId: "booking-456",
    amount: 200000,
    environment: "SANDBOX",
    credential: "xnd_development_secret",
    expiresAt: HOLD_UNTIL,
  });

  assert.equal(lastCall?.url, "https://api.xendit.co/qr_codes");
  const headers = lastCall?.init.headers as Record<string, string>;
  assert.equal(
    headers.Authorization,
    `Basic ${Buffer.from("xnd_development_secret:").toString("base64")}`,
  );
  // Bentuk callback dan verifikasi ulang mengikuti QR Codes API versi ini.
  assert.equal(headers["api-version"], "2022-07-31");

  const sentBody = JSON.parse(String(lastCall?.init.body)) as {
    channel_code: string;
    reference_id: string;
    amount: number;
    currency: string;
    expires_at: string;
  };
  assert.equal(sentBody.channel_code, "QRIS");
  assert.equal(sentBody.reference_id, "booking-456");
  assert.equal(sentBody.amount, 200000);
  assert.equal(sentBody.currency, "IDR");
  // Kedaluwarsa QR = batas bayar booking, "YYYY-MM-DDTHH:mm:ssZ" (temuan L3):
  // https://archive.developers.xendit.co/api-reference/ bagian QR Codes (api-version 2022-07-31).
  assert.equal(sentBody.expires_at, xenditExpiresAt(HOLD_UNTIL, 0));
  assert.match(sentBody.expires_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.ok(Date.parse(sentBody.expires_at) <= Date.parse(HOLD_UNTIL));

  assert.deepEqual(charge, {
    provider: "XENDIT",
    transactionId: "qr-1",
    orderId: "booking-456",
    qrString: "00020101...xendit-qr-payload",
    expiresAt: "2026-08-01T10:00:00.000Z",
  });
});

test("createQrisCharge: response non-2xx melempar error yang menyertakan pesan dari Xendit", async () => {
  mockFetchOnce(401, { error_code: "INVALID_API_KEY", message: "Secret Key tidak valid" });

  await assert.rejects(
    () =>
      xenditAdapter.createQrisCharge({
        orderId: "booking-999",
        amount: 10000,
        environment: "PRODUCTION",
        credential: "secret-key-salah",
        expiresAt: HOLD_UNTIL,
      }),
    /Secret Key tidak valid/,
  );
});

// --- ChargeRejectedError vs Error biasa --------------------------------------
// Sama seperti midtrans.test.ts: pemanggil (POST /api/bookings) butuh
// membedakan penolakan DEFINITIF gateway dari gangguan jaringan/timeout.
// Xendit tidak punya kuirk "HTTP 200 tapi body-nya gagal" seperti Midtrans,
// jadi cuma satu kondisi (HTTP non-2xx) yang perlu diuji di sini.

test("createQrisCharge: HTTP non-2xx melempar ChargeRejectedError dengan provider/providerMessage/providerStatusCode", async () => {
  mockFetchOnce(401, { error_code: "INVALID_API_KEY", message: "Secret Key tidak valid" });

  await assert.rejects(
    () =>
      xenditAdapter.createQrisCharge({
        orderId: "booking-999",
        amount: 10000,
        environment: "PRODUCTION",
        credential: "secret-key-salah",
        expiresAt: HOLD_UNTIL,
      }),
    (error: unknown) => {
      assert.ok(error instanceof ChargeRejectedError, "seharusnya ChargeRejectedError");
      assert.equal(error.provider, "XENDIT");
      assert.equal(error.providerMessage, "Secret Key tidak valid");
      assert.equal(error.providerStatusCode, "INVALID_API_KEY");
      return true;
    },
  );
});

test("createQrisCharge: kegagalan jaringan (fetch melempar) tetap Error biasa, BUKAN ChargeRejectedError", async () => {
  global.fetch = (async () => {
    throw new Error("network hiccup, koneksi terputus");
  }) as typeof fetch;

  await assert.rejects(
    () =>
      xenditAdapter.createQrisCharge({
        orderId: "order-network-fail",
        amount: 10000,
        environment: "PRODUCTION",
        credential: "xnd_development_secret",
        expiresAt: HOLD_UNTIL,
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(
        !(error instanceof ChargeRejectedError),
        "kegagalan jaringan tidak boleh diklasifikasikan sebagai penolakan gateway",
      );
      return true;
    },
  );
});

test("xenditExpiresAt: dibulatkan ke bawah ke detik penuh tanpa pecahan, tidak melewati tenggat", () => {
  assert.equal(xenditExpiresAt("2026-12-01T03:15:00.999999+00:00", 0), "2026-12-01T03:15:00Z");
  assert.equal(xenditExpiresAt("2026-12-01T03:15:00Z", 0), "2026-12-01T03:15:00Z");
});

test("xenditExpiresAt: tenggat lewat atau di bawah 20 detik melempar Error biasa", () => {
  const deadline = "2026-12-01T03:00:00Z";
  for (const nowIso of ["2026-12-01T03:01:00Z", "2026-12-01T02:59:45Z"]) {
    assert.throws(
      () => xenditExpiresAt(deadline, Date.parse(nowIso)),
      (e: unknown) => e instanceof Error && !(e instanceof ChargeRejectedError),
    );
  }
});

// ---- createCharge / cancelCharge (Task 6) ----
type FetchCall = { url: string; init: RequestInit };
function stubFetch(status: number, body: unknown) {
  const calls: FetchCall[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = original; } };
}
const chargeParams = (method: import("./methods").PaymentMethod) => ({
  reference: "bkp_abc_1", method, amount: 44000, environment: "SANDBOX" as const, credential: "xnd_development_k",
  expiresAt: new Date(Date.now() + 600_000).toISOString(), returnUrl: "https://marky.id/p", customerName: "Budi",
  customerPhone: "0812345678", description: "Potong",
});

test("createCharge VA: POST v3 payment_requests dengan timeout, display + transactionId", async () => {
  const f = stubFetch(200, { payment_request_id: "pr-1", actions: [{ descriptor: "VIRTUAL_ACCOUNT_NUMBER", value: "8881" }] });
  try {
    const c = await xenditAdapter.createCharge(chargeParams("va_bca"));
    assert.deepEqual(c, { provider: "XENDIT", reference: "bkp_abc_1", transactionId: "pr-1", display: { kind: "va", bank: "bca", number: "8881" } });
    assert.equal(f.calls[0].url, "https://api.xendit.co/v3/payment_requests");
    assert.ok(f.calls[0].init.signal);
    assert.equal((f.calls[0].init.headers as Record<string, string>)["api-version"], "2024-11-11");
  } finally { f.restore(); }
});

test("createCharge qris memakai jalur QR yang ada", async () => {
  const f = stubFetch(200, { id: "qr_1", reference_id: "bkp_abc_1", qr_string: "000201" });
  try {
    const c = await xenditAdapter.createCharge(chargeParams("qris"));
    assert.equal(c.transactionId, "qr_1");
    assert.deepEqual(c.display, { kind: "qr", qrString: "000201" });
    assert.ok(f.calls[0].url.endsWith("/qr_codes"));
  } finally { f.restore(); }
});

test("createCharge: penolakan -> ChargeRejectedError berkode; kanal belum aktif dikenali", async () => {
  const f = stubFetch(403, { error_code: "INVALID_MERCHANT_SETTINGS", message: "x" });
  try {
    const { isChannelInactive } = await import("./errors");
    await assert.rejects(xenditAdapter.createCharge(chargeParams("dana")), (e) => {
      assert.ok(e instanceof ChargeRejectedError);
      assert.equal(e.providerStatusCode, "INVALID_MERCHANT_SETTINGS");
      assert.equal(isChannelInactive(e), true);
      return true;
    });
  } finally { f.restore(); }
});

test("createCharge kartu: invoice redirect", async () => {
  const f = stubFetch(200, { id: "inv1", invoice_url: "https://checkout.xendit.co/x" });
  try {
    const c = await xenditAdapter.createCharge(chargeParams("card"));
    assert.deepEqual(c.display, { kind: "redirect", url: "https://checkout.xendit.co/x" });
    assert.equal(c.transactionId, "inv1");
  } finally { f.restore(); }
});

test("cancelCharge: invoice expire!, permintaan bayar cancel, QR UNSUPPORTED, 5xx melempar", async () => {
  const base = { reference: "r", environment: "SANDBOX" as const, credential: "k" };
  let f = stubFetch(200, {});
  try {
    assert.equal(await xenditAdapter.cancelCharge({ ...base, method: "card", transactionId: "inv1" }), "CANCELLED");
    assert.equal(f.calls[0].url, "https://api.xendit.co/invoices/inv1/expire!");
    assert.equal(f.calls[0].init.method, "POST");
    assert.ok(f.calls[0].init.signal);
    await xenditAdapter.cancelCharge({ ...base, method: "va_bca", transactionId: "pr-1" });
    assert.equal(f.calls[1].url, "https://api.xendit.co/v3/payment_requests/pr-1/cancel");
    assert.equal(await xenditAdapter.cancelCharge({ ...base, method: "qris", transactionId: "qr_1" }), "UNSUPPORTED");
    assert.equal(f.calls.length, 2);
  } finally { f.restore(); }
  f = stubFetch(400, { error_code: "X" });
  try { assert.equal(await xenditAdapter.cancelCharge({ ...base, method: "dana", transactionId: "pr-1" }), "UNSUPPORTED"); } finally { f.restore(); }
  f = stubFetch(404, {});
  try { assert.equal(await xenditAdapter.cancelCharge({ ...base, method: "dana", transactionId: "pr-1" }), "CANCELLED"); } finally { f.restore(); }
  f = stubFetch(503, {});
  try { await assert.rejects(xenditAdapter.cancelCharge({ ...base, method: "dana", transactionId: "pr-1" })); } finally { f.restore(); }
});
