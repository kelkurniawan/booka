// Test unit untuk src/lib/payments/midtrans.ts.
//
// "server-only" hanya aman di-import dengan --conditions=react-server (lihat
// script test:unit di package.json dan komentar serupa di
// src/lib/crypto/secret-box.test.ts). Modul ini sendiri tidak memanggil
// serverEnv(), jadi tidak butuh env var Supabase seperti secret-box.test.ts.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";

import type { ChargeRejectedError as ChargeRejectedErrorType } from "./errors";
import type { PaymentProviderAdapter } from "./types";

let getMidtransBaseUrl: (environment: "SANDBOX" | "PRODUCTION") => string;
let midtransCustomExpiry: typeof import("./midtrans").midtransCustomExpiry;
let midtransAdapter: PaymentProviderAdapter;
let ChargeRejectedError: typeof ChargeRejectedErrorType;

before(async () => {
  ({ getMidtransBaseUrl, midtransAdapter, midtransCustomExpiry } = await import("./midtrans"));
  ({ ChargeRejectedError } = await import("./errors"));
});

test("getMidtransBaseUrl: SANDBOX -> api.sandbox.midtrans.com", () => {
  assert.equal(getMidtransBaseUrl("SANDBOX"), "https://api.sandbox.midtrans.com/v2");
});

test("getMidtransBaseUrl: PRODUCTION -> api.midtrans.com (tanpa 'sandbox')", () => {
  assert.equal(getMidtransBaseUrl("PRODUCTION"), "https://api.midtrans.com/v2");
});

function buildSignedBody(serverKey: string) {
  const orderId = "booking-123";
  const statusCode = "200";
  const grossAmount = "150000.00";
  const signature_key = createHash("sha512")
    .update(orderId + statusCode + grossAmount + serverKey)
    .digest("hex");

  return { order_id: orderId, status_code: statusCode, gross_amount: grossAmount, signature_key };
}

test("verifyWebhookSignature: signature valid diterima", () => {
  const serverKey = "SB-Mid-server-rahasia-123";
  const body = buildSignedBody(serverKey);

  const result = midtransAdapter.verifyWebhookSignature({
    body,
    headers: {},
    credential: serverKey,
    webhookToken: null,
  });

  assert.equal(result, true);
});

test("verifyWebhookSignature: signature dari server key yang salah ditolak", () => {
  const body = buildSignedBody("server-key-asli");

  const result = midtransAdapter.verifyWebhookSignature({
    body,
    headers: {},
    credential: "server-key-yang-salah",
    webhookToken: null,
  });

  assert.equal(result, false);
});

test("verifyWebhookSignature: gross_amount diutak-atik (mismatch amount) ditolak", () => {
  const serverKey = "SB-Mid-server-rahasia-123";
  const body = buildSignedBody(serverKey);
  const tampered = { ...body, gross_amount: "999999.00" };

  const result = midtransAdapter.verifyWebhookSignature({
    body: tampered,
    headers: {},
    credential: serverKey,
    webhookToken: null,
  });

  assert.equal(result, false);
});

test("verifyWebhookSignature: field wajib hilang (order_id) ditolak, bukan throw", () => {
  const serverKey = "SB-Mid-server-rahasia-123";
  const body = buildSignedBody(serverKey);
  const { order_id: _omit, ...withoutOrderId } = body;
  void _omit;

  const result = midtransAdapter.verifyWebhookSignature({
    body: withoutOrderId,
    headers: {},
    credential: serverKey,
    webhookToken: null,
  });

  assert.equal(result, false);
});

test("verifyWebhookSignature: signature_key panjangnya beda ditolak, bukan throw (timingSafeEqual butuh panjang sama)", () => {
  const serverKey = "SB-Mid-server-rahasia-123";
  const body = { ...buildSignedBody(serverKey), signature_key: "pendek" };

  assert.doesNotThrow(() => {
    const result = midtransAdapter.verifyWebhookSignature({
      body,
      headers: {},
      credential: serverKey,
      webhookToken: null,
    });
    assert.equal(result, false);
  });
});

// --- createQrisCharge: fetch di-mock, memverifikasi URL/auth header/body yang dikirim. ---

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
const HOLD_UNTIL = new Date(Date.now() + 15 * 60_000).toISOString().replace("Z", "+00:00");

function mockFetchOnce(status: number, jsonBody: unknown) {
  global.fetch = (async (url: string | URL, init?: RequestInit) => {
    lastCall = { url: String(url), init: init ?? {} };
    return new Response(JSON.stringify(jsonBody), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

test("createQrisCharge: memanggil base URL sandbox, Basic auth dari server key, dan mem-parse qr_string", async () => {
  mockFetchOnce(201, {
    status_code: "201",
    transaction_id: "trx-1",
    order_id: "booking-123",
    qr_string: "00020101...qr-payload",
    expiry_time: "2026-08-01 10:00:00",
  });

  const charge = await midtransAdapter.createQrisCharge({
    orderId: "booking-123",
    amount: 150000,
    environment: "SANDBOX",
    credential: "server-key-abc",
    expiresAt: HOLD_UNTIL,
  });

  assert.equal(lastCall?.url, "https://api.sandbox.midtrans.com/v2/charge");
  const headers = lastCall?.init.headers as Record<string, string>;
  assert.equal(headers.Authorization, `Basic ${Buffer.from("server-key-abc:").toString("base64")}`);

  const sentBody = JSON.parse(String(lastCall?.init.body)) as {
    payment_type: string;
    transaction_details: { order_id: string; gross_amount: number };
  };
  assert.equal(sentBody.payment_type, "qris");
  assert.equal(sentBody.transaction_details.order_id, "booking-123");
  assert.equal(sentBody.transaction_details.gross_amount, 150000);

  assert.deepEqual(charge, {
    provider: "MIDTRANS",
    transactionId: "trx-1",
    orderId: "booking-123",
    qrString: "00020101...qr-payload",
    expiresAt: "2026-08-01 10:00:00",
  });
  // Tanpa notificationUrl tidak ada header override.
  assert.equal(headers["X-Override-Notification"], undefined);
});

test("createQrisCharge: notificationUrl dikirim sebagai header X-Override-Notification", async () => {
  mockFetchOnce(201, {
    status_code: "201",
    transaction_id: "trx-2",
    order_id: "booking-456",
    qr_string: "00020101...qr",
  });

  await midtransAdapter.createQrisCharge({
    orderId: "booking-456",
    amount: 50000,
    environment: "PRODUCTION",
    credential: "server-key-abc",
    expiresAt: HOLD_UNTIL,
    notificationUrl: "https://marky.id/api/webhooks/midtrans",
  });

  const headers = lastCall?.init.headers as Record<string, string>;
  assert.equal(headers["X-Override-Notification"], "https://marky.id/api/webhooks/midtrans");
});

test("createQrisCharge: response non-2xx melempar error yang menyertakan status_message", async () => {
  mockFetchOnce(402, { status_code: "402", status_message: "Server Key tidak valid" });

  await assert.rejects(
    () =>
      midtransAdapter.createQrisCharge({
        orderId: "booking-999",
        amount: 10000,
        environment: "PRODUCTION",
        credential: "server-key-salah",
        expiresAt: HOLD_UNTIL,
      }),
    /Server Key tidak valid/,
  );
});

// --- Regresi: Midtrans membalas HTTP 200 walau charge-nya gagal -------------
// Kasus nyata yang sempat lolos ke produksi: channel QRIS belum diaktifkan di
// akun merchant, Midtrans membalas HTTP 200 dengan status_code 402. Karena
// dulu hanya `response.ok` yang diperiksa, kegagalan itu dianggap sukses dan
// booking tersimpan dengan payment_url kosong -- mustahil dibayar, dan tanpa
// pembatalan kompensasi karena tidak ada yang dilempar.
test("createQrisCharge: HTTP 200 dengan status_code error tetap melempar", async () => {
  mockFetchOnce(200, {
    status_code: "402",
    status_message: "Payment channel is not activated.",
  });

  await assert.rejects(
    () =>
      midtransAdapter.createQrisCharge({
        credential: "Mid-server-uji",
        expiresAt: HOLD_UNTIL,
        environment: "SANDBOX",
        orderId: "order-402",
        amount: 15000,
      }),
    /402|Payment channel is not activated/,
  );
});

test("createQrisCharge: sukses tanpa QR sama sekali tetap melempar", async () => {
  // status_code sukses, tapi tidak ada qr_string maupun action generate-qr-code.
  mockFetchOnce(200, {
    status_code: "201",
    transaction_id: "trx-1",
    order_id: "order-tanpa-qr",
  });

  await assert.rejects(
    () =>
      midtransAdapter.createQrisCharge({
        credential: "Mid-server-uji",
        expiresAt: HOLD_UNTIL,
        environment: "SANDBOX",
        orderId: "order-tanpa-qr",
        amount: 15000,
      }),
    /tidak mengembalikan QRIS/,
  );
});

test("createQrisCharge: memakai action generate-qr-code kalau qr_string tidak ada", async () => {
  mockFetchOnce(200, {
    status_code: "201",
    transaction_id: "trx-2",
    order_id: "order-action",
    actions: [
      {
        name: "generate-qr-code",
        method: "GET",
        url: "https://api.sandbox.midtrans.com/v2/qris/trx-2/qr-code",
      },
    ],
  });

  const charge = await midtransAdapter.createQrisCharge({
    credential: "Mid-server-uji",
    expiresAt: HOLD_UNTIL,
    environment: "SANDBOX",
    orderId: "order-action",
    amount: 15000,
  });

  assert.equal(charge.qrString, "https://api.sandbox.midtrans.com/v2/qris/trx-2/qr-code");
});

// --- ChargeRejectedError vs Error biasa --------------------------------------
// Task "Peringatan koneksi pembayaran yang ditolak gateway": pemanggil (POST
// /api/bookings) butuh membedakan penolakan DEFINITIF gateway dari gangguan
// jaringan/timeout supaya tidak salah menandai koneksi merchant bermasalah
// akibat hiccup sesaat. Lihat src/lib/payments/errors.ts.

test("createQrisCharge: HTTP non-2xx melempar ChargeRejectedError dengan provider/providerMessage/providerStatusCode", async () => {
  mockFetchOnce(402, { status_code: "402", status_message: "Server Key tidak valid" });

  await assert.rejects(
    () =>
      midtransAdapter.createQrisCharge({
        orderId: "booking-999",
        amount: 10000,
        environment: "PRODUCTION",
        credential: "server-key-salah",
        expiresAt: HOLD_UNTIL,
      }),
    (error: unknown) => {
      assert.ok(error instanceof ChargeRejectedError, "seharusnya ChargeRejectedError");
      assert.equal(error.provider, "MIDTRANS");
      assert.equal(error.providerMessage, "Server Key tidak valid");
      assert.equal(error.providerStatusCode, "402");
      return true;
    },
  );
});

test("createQrisCharge: HTTP 200 dengan status_code error melempar ChargeRejectedError", async () => {
  mockFetchOnce(200, {
    status_code: "402",
    status_message: "Payment channel is not activated.",
  });

  await assert.rejects(
    () =>
      midtransAdapter.createQrisCharge({
        credential: "Mid-server-uji",
        expiresAt: HOLD_UNTIL,
        environment: "SANDBOX",
        orderId: "order-402",
        amount: 15000,
      }),
    (error: unknown) => {
      assert.ok(error instanceof ChargeRejectedError, "seharusnya ChargeRejectedError");
      assert.equal(error.provider, "MIDTRANS");
      assert.equal(error.providerMessage, "Payment channel is not activated.");
      assert.equal(error.providerStatusCode, "402");
      return true;
    },
  );
});

test("createQrisCharge: sukses tanpa QR melempar ChargeRejectedError", async () => {
  mockFetchOnce(200, {
    status_code: "201",
    transaction_id: "trx-1",
    order_id: "order-tanpa-qr",
  });

  await assert.rejects(
    () =>
      midtransAdapter.createQrisCharge({
        credential: "Mid-server-uji",
        expiresAt: HOLD_UNTIL,
        environment: "SANDBOX",
        orderId: "order-tanpa-qr",
        amount: 15000,
      }),
    (error: unknown) => {
      assert.ok(error instanceof ChargeRejectedError, "seharusnya ChargeRejectedError");
      assert.equal(error.provider, "MIDTRANS");
      assert.equal(error.providerStatusCode, "201");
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
      midtransAdapter.createQrisCharge({
        credential: "Mid-server-uji",
        expiresAt: HOLD_UNTIL,
        environment: "SANDBOX",
        orderId: "order-network-fail",
        amount: 15000,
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

// --- Kedaluwarsa QR = batas bayar booking (temuan L3) ------------------------
// https://docs.midtrans.com/docs/coreapi-advanced-features (Custom Transaction Expiry):
// order_time "YYYY-MM-DD HH:MM:SS +0700" (WIB), unit second/minute/hour/day.

test("midtransCustomExpiry: order_time WIB dan durasi detik berakhir tepat sebelum expires_at", () => {
  const expiry = midtransCustomExpiry("2026-12-01T03:15:00+00:00", Date.parse("2026-12-01T03:00:00.400Z"));
  assert.deepEqual(expiry, { order_time: "2026-12-01 10:00:00 +0700", expiry_duration: 899, unit: "second" });
});

test("midtransCustomExpiry: tenggat lewat atau di bawah 20 detik melempar Error biasa, bukan ChargeRejectedError", () => {
  for (const nowIso of ["2026-12-01T03:05:00Z", "2026-12-01T02:59:40.001Z"]) {
    assert.throws(
      () => midtransCustomExpiry("2026-12-01T03:00:00Z", Date.parse(nowIso)),
      (e: unknown) => e instanceof Error && !(e instanceof ChargeRejectedError) && /terlalu dekat/.test(e.message),
    );
  }
  assert.equal(midtransCustomExpiry("2026-12-01T03:00:00Z", Date.parse("2026-12-01T02:59:40Z")).expiry_duration, 20);
});

test("createQrisCharge: tenggat terlalu dekat ditolak sebelum memanggil gateway", async () => {
  mockFetchOnce(201, { status_code: "201", transaction_id: "t", order_id: "o", qr_string: "qr" });
  lastCall = null;
  await assert.rejects(
    () =>
      midtransAdapter.createQrisCharge({
        orderId: "booking-mepet",
        amount: 10000,
        environment: "SANDBOX",
        credential: "server-key-abc",
        expiresAt: new Date(Date.now() + 5_000).toISOString(),
      }),
    (e: unknown) => e instanceof Error && !(e instanceof ChargeRejectedError),
  );
  assert.equal(lastCall, null);
});

test("createQrisCharge: custom_expiry dikirim dan tidak melewati expires_at booking", async () => {
  mockFetchOnce(201, { status_code: "201", transaction_id: "trx-e", order_id: "booking-e", qr_string: "qr" });
  await midtransAdapter.createQrisCharge({
    orderId: "booking-e",
    amount: 10000,
    environment: "SANDBOX",
    credential: "server-key-abc",
    expiresAt: HOLD_UNTIL,
  });
  const sent = JSON.parse(String(lastCall?.init.body)) as {
    custom_expiry: { order_time: string; expiry_duration: number; unit: string };
  };
  assert.equal(sent.custom_expiry.unit, "second");
  const [date, time] = sent.custom_expiry.order_time.split(" ");
  const endMs = Date.parse(`${date}T${time}+07:00`) + sent.custom_expiry.expiry_duration * 1000;
  assert.ok(endMs <= Date.parse(HOLD_UNTIL), "QR berakhir setelah booking dibatalkan");
  assert.ok(endMs > Date.parse(HOLD_UNTIL) - 5_000, "QR berakhir jauh sebelum batas bayar");
});

// --- createCharge / cancelCharge / timeout ---

const CHARGE_BASE = {
  reference: "bkp_abc_1",
  amount: 44000,
  environment: "SANDBOX" as const,
  credential: "server-key-abc",
  expiresAt: HOLD_UNTIL,
  returnUrl: "https://marky.id/pesanan/t",
  customerName: "Budi",
  customerPhone: "0812",
  description: "Potong rambut",
};

test("createCharge va_bca: /v2/charge, signal timeout, display VA", async () => {
  mockFetchOnce(201, {
    status_code: "201",
    transaction_id: "trx-va",
    order_id: "bkp_abc_1",
    va_numbers: [{ bank: "bca", va_number: "812785002530231" }],
  });
  const charge = await midtransAdapter.createCharge({ ...CHARGE_BASE, method: "va_bca" });
  assert.equal(lastCall?.url, "https://api.sandbox.midtrans.com/v2/charge");
  assert.ok(lastCall?.init.signal);
  assert.deepEqual(charge, {
    provider: "MIDTRANS",
    reference: "bkp_abc_1",
    transactionId: "trx-va",
    display: { kind: "va", bank: "bca", number: "812785002530231" },
  });
});

test("createCharge va_bca: status_code 402 di HTTP 200 -> ChargeRejectedError dan isChannelInactive", async () => {
  mockFetchOnce(200, { status_code: "402", status_message: "Payment channel is not activated." });
  const { isChannelInactive } = await import("./errors");
  await assert.rejects(
    () => midtransAdapter.createCharge({ ...CHARGE_BASE, method: "va_bca" }),
    (e) => e instanceof ChargeRejectedError && isChannelInactive(e),
  );
  assert.equal(isChannelInactive(new Error("not activated")), false);
  assert.equal(isChannelInactive(new ChargeRejectedError("MIDTRANS", "m", "lain", "500")), false);
});

test("createCharge card: Snap, 90 detik -> duration 1, display redirect, tanpa transactionId", async () => {
  mockFetchOnce(201, { token: "t", redirect_url: "https://app.sandbox.midtrans.com/snap/v4/redirection/t" });
  const charge = await midtransAdapter.createCharge({
    ...CHARGE_BASE,
    method: "card",
    expiresAt: new Date(Date.now() + 90_000).toISOString(),
  });
  assert.equal(lastCall?.url, "https://app.sandbox.midtrans.com/snap/v1/transactions");
  const sent = JSON.parse(String(lastCall?.init.body));
  assert.equal(sent.expiry.duration, 1);
  assert.deepEqual(sent.enabled_payments, ["credit_card"]);
  assert.equal(charge.transactionId, null);
  assert.equal(charge.display.kind, "redirect");
});

test("createCharge qris: lewat jalur createQrisCharge", async () => {
  mockFetchOnce(201, { status_code: "201", transaction_id: "trx-q", order_id: "bkp_abc_1", qr_string: "0002" });
  const charge = await midtransAdapter.createCharge({ ...CHARGE_BASE, method: "qris" });
  assert.equal(JSON.parse(String(lastCall?.init.body)).payment_type, "qris");
  assert.ok(lastCall?.init.signal);
  assert.deepEqual(charge.display, { kind: "qr", qrString: "0002" });
  assert.equal(charge.reference, "bkp_abc_1");
});

test("createCheckout: fetch menerima signal", async () => {
  mockFetchOnce(201, { token: "t", redirect_url: "https://x" });
  await midtransAdapter.createCheckout({
    reference: "r", amount: 1, environment: "SANDBOX", credential: "k", description: "d",
    returnUrl: "https://x", expiresInSeconds: 90,
  });
  assert.ok(lastCall?.init.signal);
  assert.equal(JSON.parse(String(lastCall?.init.body)).expiry.duration, 1);
});

const CANCEL = { reference: "bkp_abc_1", transactionId: null, method: "va_bca" as const, environment: "SANDBOX" as const, credential: "server-key-abc" };

test("cancelCharge: POST /v2/<ref>/expire dengan Basic auth dan signal", async () => {
  mockFetchOnce(200, { status_code: "407", status_message: "Success, transaction has expired" });
  assert.equal(await midtransAdapter.cancelCharge(CANCEL), "CANCELLED");
  assert.equal(lastCall?.url, "https://api.sandbox.midtrans.com/v2/bkp_abc_1/expire");
  assert.equal(lastCall?.init.method, "POST");
  const headers = lastCall?.init.headers as Record<string, string>;
  assert.equal(headers.Authorization, `Basic ${Buffer.from("server-key-abc:").toString("base64")}`);
  assert.ok(lastCall?.init.signal);
});

test("cancelCharge: 404 (HTTP atau body) -> CANCELLED; 412 -> UNSUPPORTED; 5xx melempar", async () => {
  mockFetchOnce(404, { status_code: "404", status_message: "Transaction doesn't exist." });
  assert.equal(await midtransAdapter.cancelCharge(CANCEL), "CANCELLED");
  mockFetchOnce(200, { status_code: "404" });
  assert.equal(await midtransAdapter.cancelCharge(CANCEL), "CANCELLED");
  mockFetchOnce(200, { status_code: "412", status_message: "Merchant cannot modify the status of the transaction" });
  assert.equal(await midtransAdapter.cancelCharge(CANCEL), "UNSUPPORTED");
  mockFetchOnce(503, {});
  await assert.rejects(() => midtransAdapter.cancelCharge(CANCEL));
});

test("cancelCharge: Snap 404 -> UNSUPPORTED (halaman bayar masih hidup), Core API 404 -> CANCELLED", async () => {
  for (const method of ["card", "alfamart", "indomaret"] as const) {
    mockFetchOnce(404, { status_code: "404", status_message: "Transaction doesn't exist." });
    assert.equal(await midtransAdapter.cancelCharge({ ...CANCEL, method }), "UNSUPPORTED", method);
  }
  mockFetchOnce(404, { status_code: "404" });
  assert.equal(await midtransAdapter.cancelCharge({ ...CANCEL, method: "va_bni" }), "CANCELLED");
});
