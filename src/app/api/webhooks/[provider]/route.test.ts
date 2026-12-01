// Test unit untuk src/app/api/webhooks/[provider]/route.ts.
//
// Fix round 1 (coordinator): orkestrasi handler ini (urutan verify-before-
// write, 401 kalau signature tidak valid, update PENDING->PAID yang
// bersyarat) adalah batas keamanan utama endpoint ini, tapi sebelumnya cuma
// helper murni di webhook-status.ts yang dites -- handler-nya sendiri
// (route.ts) tidak punya regresi test sama sekali. Test ini menutup itu
// dengan menyuntik `WebhookDeps` palsu langsung ke `handleWebhook` (seam
// yang sudah ada, bukan http/MSW) supaya tiga hal ini tidak bisa diam-diam
// regresi:
//   (a) signature tidak valid -> 401, NOL panggilan UPDATE ke bookings.
//   (b) booking sudah CANCELLED/PAID -> 200, NOL panggilan UPDATE (idempoten,
//       tidak di-flip).
//   (c) booking PENDING + signature valid -> UPDATE dipanggil dengan
//       `.eq("status", "PENDING")` (bukan blind overwrite).
//
// "server-only" (dipakai admin.ts/credentials.ts yang di-import route.ts
// secara transitif) hanya aman dengan --conditions=react-server, lihat
// package.json script test:unit dan komentar serupa di
// src/lib/crypto/secret-box.test.ts.
import assert from "node:assert/strict";
import { before, mock, test } from "node:test";

import type { PaymentProviderAdapter } from "@/lib/payments/types";
import type { MerchantCredential } from "@/lib/payments/credentials";
import type { BookingStatus } from "@/types/database";

import type { handleWebhook as HandleWebhook, WebhookDeps } from "./route";

let handleWebhook: typeof HandleWebhook;

before(async () => {
  ({ handleWebhook } = await import("./route"));
});

type BookingLookupRow = { id: string; merchant_id: string; status: BookingStatus; amount_due_now: number };

type PaymentRow = {
  id: string;
  merchant_id: string;
  booking_id: string;
  method: string;
  amount: number;
  status: string;
  gateway_txn: string | null;
};

type SettleResult = { data: string | null; error: { code: string; message: string } | null };

/**
 * Admin client palsu -- meniru persis chain yang dipakai route.ts (lihat tipe
 * `WebhookAdminClient` di sana): `.from(t).select().eq().eq().maybeSingle()`
 * untuk `booking_payments` dan `bookings`, `.from("bookings").update().eq().eq()`
 * jalur lama, dan `.rpc("settle_booking_payment")`. Mencatat setiap UPDATE,
 * filter lookup, dan panggilan settle supaya test bisa menegaskan "nol UPDATE",
 * "UPDATE memuat .eq('status','PENDING')", atau "settle dengan nominal ini".
 *
 * Settle bawaan meniru SQL `settle_booking_payment`: baris PAID -> ALREADY,
 * DUPLICATE -> DUPLICATE, nominal beda -> BK102, lalu PAID bila booking
 * PENDING, DUPLICATE bila sudah PAID, LATE selain itu.
 */
function createFakeAdmin(
  booking: BookingLookupRow | null,
  cancelDuringVerify = false,
  payment: PaymentRow | null = null,
  settle?: SettleResult,
) {
  const updateCalls: { values: Record<string, unknown>; eqCalls: [string, string][] }[] = [];
  const lookups: { table: string; eqCalls: [string, string][] }[] = [];
  const settleCalls: { p_payment_id: string; p_amount: number; p_txn?: string | null }[] = [];

  function settleLikeSql(args: { p_payment_id: string; p_amount: number }): SettleResult {
    if (!payment || args.p_payment_id !== payment.id) return { data: null, error: { code: "P0002", message: "payment_not_found" } };
    if (payment.status === "PAID") return { data: "ALREADY", error: null };
    if (payment.status === "DUPLICATE") return { data: "DUPLICATE", error: null };
    if (args.p_amount !== payment.amount) return { data: null, error: { code: "BK102", message: "amount_mismatch" } };
    if (booking?.status === "PENDING") {
      payment.status = "PAID";
      booking.status = "PAID";
      return { data: "PAID", error: null };
    }
    payment.status = "DUPLICATE";
    return { data: booking?.status === "PAID" ? "DUPLICATE" : "LATE", error: null };
  }

  const admin = {
    from(table: "bookings" | "booking_payments") {
      return {
        select(_columns: string) {
          const lookup = { table, eqCalls: [] as [string, string][] };
          lookups.push(lookup);
          return {
            eq(c1: string, v1: string) {
              lookup.eqCalls.push([c1, v1]);
              return {
                eq(c2: string, v2: string) {
                  lookup.eqCalls.push([c2, v2]);
                  return {
                    async maybeSingle() {
                      return { data: table === "booking_payments" ? payment : booking, error: null as unknown };
                    },
                  };
                },
              };
            },
          };
        },
        update(values: Record<string, unknown>) {
          const call = { values, eqCalls: [] as [string, string][] };
          updateCalls.push(call);
          return {
            eq(c1: string, v1: string) {
              call.eqCalls.push([c1, v1]);
              return {
                eq(c2: string, v2: string) {
                  call.eqCalls.push([c2, v2]);
                  return {
                    async select(_columns: "id") {
                      // Cron membatalkan booking selagi gateway diverifikasi.
                      if (booking && cancelDuringVerify) booking.status = "CANCELLED";
                      // Meniru UPDATE bersyarat: hanya baris PENDING yang berubah.
                      if (booking && c2 === "status" && booking.status === v2) {
                        booking.status = values.status as BookingStatus;
                        return { data: [{ id: booking.id }], error: null as unknown };
                      }
                      return { data: [] as { id: string }[], error: null as unknown };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
    async rpc(fn: "settle_booking_payment", args: { p_payment_id: string; p_amount: number; p_txn?: string | null }) {
      assert.equal(fn, "settle_booking_payment");
      settleCalls.push(args);
      return settle ?? settleLikeSql(args);
    },
  };

  return { admin, updateCalls, lookups, settleCalls };
}

const VALID_CREDENTIAL: MerchantCredential = {
  environment: "SANDBOX",
  credential: "server-key-123",
  webhookToken: null,
};

function makeAdapter(verifyResult: boolean): PaymentProviderAdapter {
  return {
    provider: "MIDTRANS",
    async createQrisCharge() {
      throw new Error("tidak dipakai di test ini");
    },
    async createCheckout() {
      throw new Error("tidak dipakai di test ini");
    },
    async createCharge() {
      throw new Error("tidak dipakai di test ini");
    },
    async cancelCharge() {
      throw new Error("tidak dipakai di test ini");
    },
    verifyWebhookSignature: () => verifyResult,
  };
}

function makeDeps(params: {
  booking: BookingLookupRow | null;
  // Wajib diisi eksplisit (bukan `?:` + `??`) -- membedakan "kredensial
  // ditemukan" (VALID_CREDENTIAL) dari "sengaja null" (tidak ditemukan)
  // harus jelas di titik pemanggilan, bukan bergantung pada default yang
  // gampang salah kalau null dianggap "tidak diisi" oleh `??`.
  credential: MerchantCredential | null;
  verifyResult?: boolean;
  paidEventError?: unknown;
  /** Jawaban API status gateway; bawaan: Midtrans settlement Rp100.000 untuk booking-1. */
  gateway?: { status: number; body: unknown } | "offline";
  cancelDuringVerify?: boolean;
  /** Baris `booking_payments`; null (bawaan) = kode dari aplikasi lama, jalur lama. */
  payment?: PaymentRow | null;
  /** Jawaban `settle_booking_payment` yang dipaksakan; bawaan meniru SQL. */
  settle?: SettleResult;
  /** Merchant pemilik baris akun demo (bawaan false). */
  demo?: boolean;
}) {
  const { admin, updateCalls, lookups, settleCalls } = createFakeAdmin(
    params.booking,
    params.cancelDuringVerify,
    params.payment ?? null,
    params.settle,
  );
  const gatewayCalls: string[] = [];
  const gateway = params.gateway ?? { status: 200, body: midtransGatewayStatus() };
  const paidNotifications: string[] = [];
  const paidEvents: string[] = [];
  const demoLookups: string[] = [];
  const deps: WebhookDeps = {
    createAdminClient: () => admin as unknown as ReturnType<WebhookDeps["createAdminClient"]>,
    loadMerchantCredential: async () => params.credential,
    isDemoMerchant: async (id) => {
      demoLookups.push(id);
      return params.demo === true && id === (params.payment?.merchant_id ?? params.booking?.merchant_id);
    },
    getAdapter: () => makeAdapter(params.verifyResult ?? true),
    onPaid: (bookingId) => paidNotifications.push(bookingId),
    recordPaidEvent: async (bookingId) => {
      paidEvents.push(bookingId);
      return params.paidEventError ?? null;
    },
    fetch: (async (url: string | URL | Request) => {
      gatewayCalls.push(String(url));
      if (gateway === "offline") throw new TypeError("fetch failed");
      return new Response(JSON.stringify(gateway.body), { status: gateway.status });
    }) as typeof fetch,
  };
  return { deps, updateCalls, paidNotifications, paidEvents, gatewayCalls, lookups, settleCalls, demoLookups };
}

function midtransGatewayStatus(over: Record<string, unknown> = {}) {
  return { status_code: "200", transaction_status: "settlement", order_id: "booking-1", gross_amount: "100000.00", ...over };
}

const midtransSettlementBody = {
  order_id: "booking-1",
  status_code: "200",
  gross_amount: "100000.00",
  transaction_status: "settlement",
  signature_key: "tidak-relevan-verifyWebhookSignature-di-stub",
};

// --- (a) signature tidak valid -> 401, nol UPDATE ---------------------------

test("handleWebhook: signature tidak valid -> 401 dan tidak memanggil UPDATE sama sekali", async () => {
  const { deps, updateCalls, paidNotifications } = makeDeps({
    booking: { id: "booking-1", merchant_id: "merchant-1", status: "PENDING", amount_due_now: 100000 },
    credential: VALID_CREDENTIAL,
    verifyResult: false,
  });

  const response = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

  assert.equal(response.status, 401);
  assert.equal(updateCalls.length, 0);
  // Webhook palsu tidak boleh bisa memicu WhatsApp ke pelanggan.
  assert.deepEqual(paidNotifications, []);
});

// --- (b) booking sudah terminal (CANCELLED/PAID) -> 200, nol UPDATE --------

test("handleWebhook: booking sudah CANCELLED (signature valid) -> 200, tidak di-flip, nol UPDATE", async () => {
  const { deps, updateCalls, paidNotifications } = makeDeps({
    booking: { id: "booking-2", merchant_id: "merchant-1", status: "CANCELLED", amount_due_now: 100000 },
    credential: VALID_CREDENTIAL,
    verifyResult: true,
  });

  const response = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

  assert.equal(response.status, 200);
  assert.equal(updateCalls.length, 0);
  assert.deepEqual(paidNotifications, []);
});

test("handleWebhook: booking sudah PAID (signature valid, event duplikat) -> 200, nol UPDATE", async () => {
  const { deps, updateCalls, paidNotifications, paidEvents } = makeDeps({
    booking: { id: "booking-3", merchant_id: "merchant-1", status: "PAID", amount_due_now: 100000 },
    credential: VALID_CREDENTIAL,
    verifyResult: true,
  });

  const response = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

  assert.equal(response.status, 200);
  assert.equal(updateCalls.length, 0);
  // Dipicu ulang sebagai kesempatan kedua; notification_log mencegah kirim ganda.
  assert.deepEqual(paidNotifications, ["booking-3"]);
  assert.deepEqual(paidEvents, ["booking-3"]);
});

// --- (c) booking PENDING + signature valid -> UPDATE bersyarat -------------

test("handleWebhook: booking PENDING + signature valid + settlement -> UPDATE dipanggil dengan .eq('status','PENDING')", async () => {
  const { deps, updateCalls, paidNotifications } = makeDeps({
    booking: { id: "booking-4", merchant_id: "merchant-1", status: "PENDING", amount_due_now: 100000 },
    credential: VALID_CREDENTIAL,
    verifyResult: true,
  });

  const response = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

  assert.equal(response.status, 200);
  assert.equal(updateCalls.length, 1);

  const [update] = updateCalls;
  assert.equal(update.values.status, "PAID");
  assert.ok(typeof update.values.paid_at === "string" && update.values.paid_at.length > 0);

  // Bukan blind overwrite -- WAJIB ada .eq("status", "PENDING") di antara
  // filter-nya (di samping .eq("id", ...)), supaya dua webhook yang datang
  // nyaris bersamaan tidak keduanya sukses meng-update baris yang sama.
  assert.ok(
    update.eqCalls.some(([column, value]) => column === "status" && value === "PENDING"),
    `update harus difilter .eq("status","PENDING"), tapi eqCalls = ${JSON.stringify(update.eqCalls)}`,
  );
  assert.ok(update.eqCalls.some(([column, value]) => column === "id" && value === "booking-4"));
  assert.deepEqual(paidNotifications, ["booking-4"]);
});

test("handleWebhook: kredensial merchant tidak ditemukan -> 401, nol UPDATE (signature tidak bisa diverifikasi sama sekali)", async () => {
  const { deps, updateCalls } = makeDeps({
    booking: { id: "booking-5", merchant_id: "merchant-1", status: "PENDING", amount_due_now: 100000 },
    credential: null,
  });

  const response = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

  assert.equal(response.status, 401);
  assert.equal(updateCalls.length, 0);
});

test("handleWebhook: PENDING -> PAID mencatat kejadian PAID; kegagalannya tidak menggagalkan webhook", async () => {
  const { deps, paidEvents } = makeDeps({
    booking: { id: "booking-1", merchant_id: "merchant-1", status: "PENDING", amount_due_now: 100000 },
    credential: VALID_CREDENTIAL,
    paidEventError: { code: "XX000" },
  });
  const res = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);
  assert.equal(res.status, 200);
  assert.deepEqual(paidEvents, ["booking-1"]);
});

// --- Verifikasi ulang ke gateway (M1, M2) -----------------------------------

/** Menangkap console.warn/error supaya kode BK106/BK107 di log bisa ditegaskan. */
function captureLogs(t: { after(fn: () => void): void }) {
  const lines: string[] = [];
  for (const level of ["warn", "error"] as const) {
    const m = mock.method(console, level, (...args: unknown[]) => {
      lines.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
    });
    t.after(() => m.mock.restore());
  }
  return lines;
}

const pendingBooking = (id = "booking-1"): BookingLookupRow => ({
  id,
  merchant_id: "merchant-1",
  status: "PENDING",
  amount_due_now: 100000,
});

test("verifikasi: notifikasi lunas tetapi API masih pending (tertinggal) -> 503 BK107 supaya diulang, tanpa UPDATE", async (t) => {
  const logs = captureLogs(t);
  const { deps, updateCalls, paidNotifications, gatewayCalls } = makeDeps({
    booking: pendingBooking(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransGatewayStatus({ status_code: "201", transaction_status: "pending" }) },
  });

  const res = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "BK107");
  assert.equal(updateCalls.length, 0);
  assert.deepEqual(paidNotifications, []);
  // Koneksi SANDBOX (kunci tanpa SB-): host mengikuti environment koneksi.
  assert.deepEqual(gatewayCalls, ["https://api.sandbox.midtrans.com/v2/booking-1/status"]);
  assert.ok(logs.some((l) => l.includes("BK107")), logs.join("\n"));
  assert.ok(!logs.some((l) => l.includes("BK106")));
});

test("verifikasi: API bilang gagal (expire) -> tetap PENDING, 200, log BK106", async (t) => {
  const logs = captureLogs(t);
  const { deps, updateCalls } = makeDeps({
    booking: pendingBooking(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransGatewayStatus({ status_code: "407", transaction_status: "expire" }) },
  });

  const res = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

  assert.equal(res.status, 200);
  assert.equal(updateCalls.length, 0);
  assert.ok(logs.some((l) => l.includes("BK106")), logs.join("\n"));
});

test("verifikasi: API bilang lunas tanpa nominal -> 503 BK107, bukan BK106", async (t) => {
  const logs = captureLogs(t);
  const { deps, updateCalls } = makeDeps({
    booking: pendingBooking(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransGatewayStatus({ gross_amount: undefined }) },
  });

  const res = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

  assert.equal(res.status, 503);
  assert.equal(updateCalls.length, 0);
  assert.ok(logs.some((l) => l.includes("BK107")));
});

test("verifikasi: jumlah dari API lebih kecil dari amount_due_now -> tetap PENDING, log BK106", async (t) => {
  const logs = captureLogs(t);
  const { deps, updateCalls } = makeDeps({
    booking: pendingBooking(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransGatewayStatus({ gross_amount: "99999.00" }) },
  });

  const res = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

  assert.equal(res.status, 200);
  assert.equal(updateCalls.length, 0);
  assert.ok(logs.some((l) => l.includes("BK106")));
});

test("verifikasi: API gateway gagal (500 atau jaringan) -> 503 BK107, tidak ada UPDATE", async (t) => {
  const logs = captureLogs(t);
  for (const gateway of [{ status: 500, body: {} }, "offline"] as const) {
    const { deps, updateCalls, paidNotifications } = makeDeps({
      booking: pendingBooking(),
      credential: VALID_CREDENTIAL,
      gateway,
    });

    const res = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, "BK107");
    assert.equal(updateCalls.length, 0);
    assert.deepEqual(paidNotifications, []);
  }
  assert.ok(logs.some((l) => l.includes("BK107")));
});

test("verifikasi: jalur sukses menandai PAID sekali walau notifikasi dikirim ulang", async () => {
  const booking = pendingBooking();
  const { deps, updateCalls, paidNotifications } = makeDeps({ booking, credential: VALID_CREDENTIAL });

  assert.equal((await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps)).status, 200);
  assert.equal((await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps)).status, 200);

  assert.equal(updateCalls.length, 1);
  assert.equal(booking.status, "PAID");
  // Kiriman kedua hanya memicu ulang notifikasi (dijaga notification_log), bukan UPDATE.
  assert.deepEqual(paidNotifications, ["booking-1", "booking-1"]);
});

test("verifikasi: notifikasi non-lunas tidak memanggil API gateway", async () => {
  const { deps, updateCalls, gatewayCalls } = makeDeps({ booking: pendingBooking(), credential: VALID_CREDENTIAL });
  const res = await handleWebhook(
    "MIDTRANS",
    { ...midtransSettlementBody, status_code: "201", transaction_status: "pending" },
    {},
    deps,
  );
  assert.equal(res.status, 200);
  assert.equal(updateCalls.length, 0);
  assert.equal(gatewayCalls.length, 0);
});

const xenditBody = (over: Record<string, unknown> = {}) => ({
  event: "qr.payment",
  data: { id: "qrpy_1", qr_id: "qr_1", reference_id: "booking-1", status: "SUCCEEDED", amount: 100000, ...over },
});

test("verifikasi Xendit: token benar tetapi API belum mencatat pembayaran (PENDING) -> 503 BK107, tanpa UPDATE", async (t) => {
  const logs = captureLogs(t);
  const { deps, updateCalls, gatewayCalls } = makeDeps({
    booking: pendingBooking(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: { has_more: false, data: [] } },
  });

  const res = await handleWebhook("XENDIT", xenditBody(), { "x-callback-token": "t" }, deps);

  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "BK107");
  assert.equal(updateCalls.length, 0);
  assert.deepEqual(gatewayCalls, ["https://api.xendit.co/qr_codes/qr_1/payments"]);
  assert.ok(logs.some((l) => l.includes("BK107")));
});

test("verifikasi Xendit: QR tidak ada di API (FAILED) -> 200, log BK106", async (t) => {
  const logs = captureLogs(t);
  const { deps, updateCalls } = makeDeps({
    booking: pendingBooking(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 404, body: { error_code: "DATA_NOT_FOUND" } },
  });

  const res = await handleWebhook("XENDIT", xenditBody(), {}, deps);

  assert.equal(res.status, 200);
  assert.equal(updateCalls.length, 0);
  assert.ok(logs.some((l) => l.includes("BK106")));
});

test("verifikasi Xendit: qr_id milik pembayaran booking lain -> tetap PENDING", async (t) => {
  captureLogs(t);
  const { deps, updateCalls } = makeDeps({
    booking: pendingBooking(),
    credential: VALID_CREDENTIAL,
    gateway: {
      status: 200,
      body: { data: [{ status: "SUCCEEDED", amount: 100000, qr_id: "qr_lain", reference_id: "booking-lain" }] },
    },
  });

  const res = await handleWebhook("XENDIT", xenditBody({ qr_id: "qr_lain" }), {}, deps);

  assert.equal(res.status, 200);
  assert.equal(updateCalls.length, 0);
});

test("verifikasi Xendit: API bilang SUCCEEDED dengan jumlah dan referensi cocok -> PAID", async () => {
  const { deps, updateCalls } = makeDeps({
    booking: pendingBooking(),
    credential: VALID_CREDENTIAL,
    gateway: {
      status: 200,
      body: { data: [{ status: "SUCCEEDED", amount: 100000, qr_id: "qr_1", reference_id: "booking-1" }] },
    },
  });

  assert.equal((await handleWebhook("XENDIT", xenditBody(), {}, deps)).status, 200);
  assert.equal(updateCalls.length, 1);
});

test("verifikasi Xendit: callback bertoken sah tanpa qr_id -> 503 BK107, tanpa UPDATE dan tanpa panggilan API", async (t) => {
  const logs = captureLogs(t);
  const { deps, updateCalls, gatewayCalls } = makeDeps({ booking: pendingBooking(), credential: VALID_CREDENTIAL });
  const body = { event: "qr.payment", data: { reference_id: "booking-1", status: "SUCCEEDED", amount: 100000 } };

  const res = await handleWebhook("XENDIT", body, {}, deps);

  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "BK107");
  assert.equal(updateCalls.length, 0);
  assert.equal(gatewayCalls.length, 0);
  assert.ok(logs.some((l) => l.includes("BK107")));
});

test("verifikasi Midtrans: koneksi PRODUCTION memakai host produksi", async () => {
  const { deps, gatewayCalls } = makeDeps({
    booking: pendingBooking(),
    credential: { ...VALID_CREDENTIAL, environment: "PRODUCTION" },
  });
  assert.equal((await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps)).status, 200);
  assert.deepEqual(gatewayCalls, ["https://api.midtrans.com/v2/booking-1/status"]);
});

test("sandbox diblokir (produksi live-only): 200 tanpa verifikasi, tanpa UPDATE, log BK108", async (t) => {
  const logs = captureLogs(t);
  const saved = { VERCEL_ENV: process.env.VERCEL_ENV, ALLOW: process.env.ALLOW_SANDBOX_PAYMENTS };
  t.after(() => {
    process.env.VERCEL_ENV = saved.VERCEL_ENV;
    process.env.ALLOW_SANDBOX_PAYMENTS = saved.ALLOW;
    if (saved.VERCEL_ENV === undefined) delete process.env.VERCEL_ENV;
    if (saved.ALLOW === undefined) delete process.env.ALLOW_SANDBOX_PAYMENTS;
  });
  process.env.VERCEL_ENV = "production";
  delete process.env.ALLOW_SANDBOX_PAYMENTS;

  const sandbox = makeDeps({ booking: pendingBooking(), credential: VALID_CREDENTIAL });
  const res = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, sandbox.deps);
  assert.equal(res.status, 200);
  assert.equal(sandbox.updateCalls.length, 0);
  assert.equal(sandbox.gatewayCalls.length, 0);
  assert.deepEqual(sandbox.paidNotifications, []);
  assert.ok(logs.some((l) => l.includes("BK108")));

  // Koneksi PRODUCTION di lingkungan yang sama tetap diproses.
  const live = makeDeps({ booking: pendingBooking(), credential: { ...VALID_CREDENTIAL, environment: "PRODUCTION" } });
  assert.equal((await handleWebhook("MIDTRANS", midtransSettlementBody, {}, live.deps)).status, 200);
  assert.equal(live.updateCalls.length, 1);
});

test("sandbox di produksi: booking merchant DEMO diverifikasi dan dilunasi, merchant biasa tetap diabaikan", async (t) => {
  captureLogs(t);
  const saved = { VERCEL_ENV: process.env.VERCEL_ENV, ALLOW: process.env.ALLOW_SANDBOX_PAYMENTS };
  t.after(() => {
    if (saved.VERCEL_ENV === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = saved.VERCEL_ENV;
    if (saved.ALLOW === undefined) delete process.env.ALLOW_SANDBOX_PAYMENTS; else process.env.ALLOW_SANDBOX_PAYMENTS = saved.ALLOW;
  });
  process.env.VERCEL_ENV = "production";
  delete process.env.ALLOW_SANDBOX_PAYMENTS;

  const demo = makeDeps({ booking: pendingBooking(), credential: VALID_CREDENTIAL, demo: true });
  assert.equal((await handleWebhook("MIDTRANS", midtransSettlementBody, {}, demo.deps)).status, 200);
  assert.equal(demo.updateCalls.length, 1);
  assert.equal(demo.gatewayCalls.length, 1);

  const regular = makeDeps({ booking: pendingBooking(), credential: VALID_CREDENTIAL, demo: false });
  assert.equal((await handleWebhook("MIDTRANS", midtransSettlementBody, {}, regular.deps)).status, 200);
  assert.equal(regular.updateCalls.length, 0);
  assert.equal(regular.gatewayCalls.length, 0);
});

test("kredensial PRODUCTION: demo_role tidak dicari sama sekali", async (t) => {
  captureLogs(t);
  const live = makeDeps({ booking: pendingBooking(), credential: { ...VALID_CREDENTIAL, environment: "PRODUCTION" } });
  assert.equal((await handleWebhook("MIDTRANS", midtransSettlementBody, {}, live.deps)).status, 200);
  assert.deepEqual(live.demoLookups, []);
});

test("booking dibatalkan cron selama verifikasi: UPDATE nol baris -> 200, peringatan dengan bookingId dan orderId, tanpa notifikasi", async (t) => {
  const logs = captureLogs(t);
  const { deps, updateCalls, paidNotifications, paidEvents } = makeDeps({
    booking: pendingBooking(),
    credential: VALID_CREDENTIAL,
    cancelDuringVerify: true,
  });

  const res = await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps);

  assert.equal(res.status, 200);
  assert.equal(updateCalls.length, 1);
  assert.deepEqual(paidNotifications, []);
  assert.deepEqual(paidEvents, []);
  const warning = logs.find((l) => l.includes("tidak lagi PENDING"));
  assert.ok(warning, logs.join("\n"));
  assert.ok(warning.includes("booking-1") && warning.includes("orderId"));
  assert.ok(!warning.includes("server-key-123"), "kunci tidak boleh masuk log");
});

// --- Jalur baris kode bayar (`booking_payments`) ---------------------------

const REF = "bkp_0123456789abcdef0123456789abcdef_1";

const paymentRow = (over: Partial<PaymentRow> = {}): PaymentRow => ({
  id: "pay-1",
  merchant_id: "merchant-1",
  booking_id: "booking-1",
  method: "qris",
  amount: 100000,
  status: "PENDING",
  gateway_txn: null,
  ...over,
});

const midtransRefBody = { ...midtransSettlementBody, order_id: REF };
const midtransRefStatus = (over: Record<string, unknown> = {}) =>
  midtransGatewayStatus({ order_id: REF, transaction_id: "mt-txn-1", ...over });

test("kode bayar: settle dipanggil dengan id baris dan nominal terverifikasi, lalu notifikasi dan funnel", async () => {
  const { deps, settleCalls, updateCalls, paidNotifications, paidEvents, lookups, gatewayCalls } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus() },
  });

  const res = await handleWebhook("MIDTRANS", midtransRefBody, {}, deps);

  assert.equal(res.status, 200);
  assert.deepEqual(lookups[0], {
    table: "booking_payments",
    eqCalls: [
      ["reference", REF],
      ["provider", "MIDTRANS"],
    ],
  });
  assert.deepEqual(gatewayCalls, [`https://api.sandbox.midtrans.com/v2/${REF}/status`]);
  assert.deepEqual(settleCalls, [{ p_payment_id: "pay-1", p_amount: 100000, p_txn: "mt-txn-1" }]);
  // Jalur baru tidak pernah menulis bookings langsung: hanya lewat settle.
  assert.equal(updateCalls.length, 0);
  assert.deepEqual(paidNotifications, ["booking-1"]);
  assert.deepEqual(paidEvents, ["booking-1"]);
});

test("kode bayar: baris SUPERSEDED tetap diverifikasi dan dilunasi", async () => {
  const { deps, settleCalls, gatewayCalls, paidNotifications } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow({ status: "SUPERSEDED" }),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus() },
  });

  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 200);
  assert.equal(gatewayCalls.length, 1);
  assert.equal(settleCalls.length, 1);
  assert.deepEqual(paidNotifications, ["booking-1"]);
});

test("kode bayar: booking CANCELLED -> verifikasi tetap berjalan, hasil LATE, tanpa notifikasi dan funnel", async (t) => {
  const logs = captureLogs(t);
  const { deps, settleCalls, gatewayCalls, paidNotifications, paidEvents } = makeDeps({
    booking: { ...pendingBooking(), status: "CANCELLED" },
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus() },
  });

  const res = await handleWebhook("MIDTRANS", midtransRefBody, {}, deps);

  assert.equal(res.status, 200);
  assert.equal(gatewayCalls.length, 1);
  assert.equal(settleCalls.length, 1);
  assert.deepEqual(paidNotifications, []);
  assert.deepEqual(paidEvents, []);
  const warning = logs.find((l) => l.includes("LATE"));
  assert.ok(warning && warning.includes("booking-1"), logs.join("\n"));
});

test("kode bayar: settle DUPLICATE (booking sudah lunas lewat kode lain) -> 200, peringatan, tanpa notifikasi", async (t) => {
  const logs = captureLogs(t);
  const { deps, paidNotifications, paidEvents } = makeDeps({
    booking: { ...pendingBooking(), status: "PAID" },
    payment: paymentRow({ status: "EXPIRED" }),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus() },
  });

  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 200);
  assert.deepEqual(paidNotifications, []);
  assert.deepEqual(paidEvents, []);
  assert.ok(logs.some((l) => l.includes("DUPLICATE") && l.includes("booking-1")), logs.join("\n"));
});

test("kode bayar: settle ALREADY (webhook lain menang) -> notifikasi dan funnel sebagai kesempatan kedua", async () => {
  const { deps, paidNotifications, paidEvents } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus() },
    settle: { data: "ALREADY", error: null },
  });

  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 200);
  assert.deepEqual(paidNotifications, ["booking-1"]);
  assert.deepEqual(paidEvents, ["booking-1"]);
});

test("kode bayar: baris sudah PAID -> notifikasi ulang tanpa verifikasi dan tanpa settle", async () => {
  const { deps, settleCalls, gatewayCalls, paidNotifications, paidEvents } = makeDeps({
    booking: { ...pendingBooking(), status: "PAID" },
    payment: paymentRow({ status: "PAID" }),
    credential: VALID_CREDENTIAL,
  });

  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 200);
  assert.equal(gatewayCalls.length, 0);
  assert.equal(settleCalls.length, 0);
  assert.deepEqual(paidNotifications, ["booking-1"]);
  assert.deepEqual(paidEvents, ["booking-1"]);
});

test("kode bayar: baris DUPLICATE -> 200 tanpa verifikasi, settle, atau notifikasi", async () => {
  const { deps, settleCalls, gatewayCalls, paidNotifications } = makeDeps({
    booking: { ...pendingBooking(), status: "PAID" },
    payment: paymentRow({ status: "DUPLICATE" }),
    credential: VALID_CREDENTIAL,
  });

  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 200);
  assert.equal(gatewayCalls.length, 0);
  assert.equal(settleCalls.length, 0);
  assert.deepEqual(paidNotifications, []);
});

test("kode bayar: tidak ada baris tetapi bookings.payment_reference cocok -> jalur lama (UPDATE bersyarat)", async () => {
  const { deps, lookups, settleCalls, updateCalls, paidNotifications } = makeDeps({
    booking: pendingBooking(),
    payment: null,
    credential: VALID_CREDENTIAL,
  });

  assert.equal((await handleWebhook("MIDTRANS", midtransSettlementBody, {}, deps)).status, 200);
  assert.deepEqual(
    lookups.map((l) => l.table),
    ["booking_payments", "bookings"],
  );
  assert.deepEqual(lookups[1].eqCalls, [
    ["payment_reference", "booking-1"],
    ["payment_provider", "MIDTRANS"],
  ]);
  assert.equal(settleCalls.length, 0);
  assert.equal(updateCalls.length, 1);
  assert.ok(updateCalls[0].eqCalls.some(([c, v]) => c === "status" && v === "PENDING"));
  assert.deepEqual(paidNotifications, ["booking-1"]);
});

test("kode bayar: nominal API beda dengan baris -> 200 BK106 tanpa settle", async (t) => {
  const logs = captureLogs(t);
  const { deps, settleCalls, paidNotifications } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus({ gross_amount: "99999.00" }) },
  });

  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 200);
  assert.equal(settleCalls.length, 0);
  assert.deepEqual(paidNotifications, []);
  assert.ok(logs.some((l) => l.includes("BK106")), logs.join("\n"));
});

test("kode bayar: referensi API beda -> 200 BK106 tanpa settle", async (t) => {
  const logs = captureLogs(t);
  const { deps, settleCalls } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus({ order_id: "bkp_lain_1" }) },
  });

  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 200);
  assert.equal(settleCalls.length, 0);
  assert.ok(logs.some((l) => l.includes("BK106")));
});

test("kode bayar: API masih PENDING -> 503 BK107 tanpa settle", async (t) => {
  const logs = captureLogs(t);
  const { deps, settleCalls } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus({ status_code: "201", transaction_status: "pending" }) },
  });

  const res = await handleWebhook("MIDTRANS", midtransRefBody, {}, deps);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "BK107");
  assert.equal(settleCalls.length, 0);
  assert.ok(logs.some((l) => l.includes("BK107")));
});

test("kode bayar: signature tidak valid -> 401 tanpa verifikasi dan tanpa settle", async (t) => {
  captureLogs(t);
  const { deps, settleCalls, gatewayCalls, paidNotifications } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    verifyResult: false,
  });

  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 401);
  assert.equal(gatewayCalls.length, 0);
  assert.equal(settleCalls.length, 0);
  assert.deepEqual(paidNotifications, []);
});

test("kode bayar: kredensial tidak ada -> 401 tanpa settle", async (t) => {
  captureLogs(t);
  const { deps, settleCalls } = makeDeps({ booking: pendingBooking(), payment: paymentRow(), credential: null });
  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 401);
  assert.equal(settleCalls.length, 0);
});

test("kode bayar: sandbox diblokir -> 200 tanpa verifikasi dan tanpa settle, log BK108", async (t) => {
  const logs = captureLogs(t);
  const saved = { VERCEL_ENV: process.env.VERCEL_ENV, ALLOW: process.env.ALLOW_SANDBOX_PAYMENTS };
  t.after(() => {
    process.env.VERCEL_ENV = saved.VERCEL_ENV;
    process.env.ALLOW_SANDBOX_PAYMENTS = saved.ALLOW;
    if (saved.VERCEL_ENV === undefined) delete process.env.VERCEL_ENV;
    if (saved.ALLOW === undefined) delete process.env.ALLOW_SANDBOX_PAYMENTS;
  });
  process.env.VERCEL_ENV = "production";
  delete process.env.ALLOW_SANDBOX_PAYMENTS;

  const { deps, settleCalls, gatewayCalls } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
  });
  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 200);
  assert.equal(gatewayCalls.length, 0);
  assert.equal(settleCalls.length, 0);
  assert.ok(logs.some((l) => l.includes("BK108")));
});

test("kode bayar: sandbox di produksi, merchant DEMO dilunasi, merchant biasa tidak", async (t) => {
  captureLogs(t);
  const saved = { VERCEL_ENV: process.env.VERCEL_ENV, ALLOW: process.env.ALLOW_SANDBOX_PAYMENTS };
  t.after(() => {
    if (saved.VERCEL_ENV === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = saved.VERCEL_ENV;
    if (saved.ALLOW === undefined) delete process.env.ALLOW_SANDBOX_PAYMENTS; else process.env.ALLOW_SANDBOX_PAYMENTS = saved.ALLOW;
  });
  process.env.VERCEL_ENV = "production";
  delete process.env.ALLOW_SANDBOX_PAYMENTS;

  const demo = makeDeps({
    booking: pendingBooking(), payment: paymentRow(), credential: VALID_CREDENTIAL, demo: true,
    gateway: { status: 200, body: midtransRefStatus() },
  });
  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, demo.deps)).status, 200);
  assert.equal(demo.settleCalls.length, 1);

  const regular = makeDeps({ booking: pendingBooking(), payment: paymentRow(), credential: VALID_CREDENTIAL, demo: false });
  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, regular.deps)).status, 200);
  assert.equal(regular.settleCalls.length, 0);
  assert.equal(regular.gatewayCalls.length, 0);
});

test("kode bayar: settle 55P03 (kunci merchant penuh) -> 503 BUSY supaya gateway mengulang", async (t) => {
  captureLogs(t);
  const { deps, paidNotifications } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus() },
    settle: { data: null, error: { code: "55P03", message: "canceling statement due to lock timeout" } },
  });

  const res = await handleWebhook("MIDTRANS", midtransRefBody, {}, deps);
  assert.equal(res.status, 503);
  const json = await res.json();
  assert.equal(json.error, "BUSY");
  assert.equal(json.message, "Sedang ramai, coba lagi sebentar.");
  assert.ok(!JSON.stringify(json).includes("lock timeout"), "teks Postgres tidak boleh bocor");
  assert.deepEqual(paidNotifications, []);
});

test("kode bayar: settle P0002 (baris hilang) -> 200 dan log, bukan galat kuota", async (t) => {
  const logs = captureLogs(t);
  const { deps, paidNotifications } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus() },
    settle: { data: null, error: { code: "P0002", message: "payment_not_found" } },
  });

  const res = await handleWebhook("MIDTRANS", midtransRefBody, {}, deps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.deepEqual(paidNotifications, []);
  assert.ok(logs.some((l) => l.includes("pay-1")), logs.join("\n"));
});

test("kode bayar: settle BK102 (nominal beda di SQL) -> 200 dan log", async (t) => {
  const logs = captureLogs(t);
  const { deps, paidNotifications } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus() },
    settle: { data: null, error: { code: "BK102", message: "amount_mismatch" } },
  });

  assert.equal((await handleWebhook("MIDTRANS", midtransRefBody, {}, deps)).status, 200);
  assert.deepEqual(paidNotifications, []);
  assert.ok(logs.some((l) => l.includes("BK102")));
});

test("kode bayar: settle galat lain -> 500 tanpa teks Postgres", async (t) => {
  captureLogs(t);
  const { deps, paidNotifications } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow(),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: midtransRefStatus() },
    settle: { data: null, error: { code: "XX000", message: "rahasia internal" } },
  });

  const res = await handleWebhook("MIDTRANS", midtransRefBody, {}, deps);
  assert.equal(res.status, 500);
  assert.ok(!JSON.stringify(await res.json()).includes("rahasia internal"));
  assert.deepEqual(paidNotifications, []);
});

const xenditCaptureBody = (over: Record<string, unknown> = {}) => ({
  event: "payment.capture",
  data: {
    payment_id: "py-1",
    payment_request_id: "pr-body",
    reference_id: REF,
    status: "SUCCEEDED",
    request_amount: 100000,
    ...over,
  },
});

const xenditPr = (over: Record<string, unknown> = {}) => ({
  payment_request_id: "pr-db",
  reference_id: REF,
  status: "SUCCEEDED",
  request_amount: 100000,
  ...over,
});

test("kode bayar Xendit VA: verifikasi ke permintaan bayar memakai gateway_txn, bukan id di body", async () => {
  const { deps, gatewayCalls, settleCalls } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow({ method: "va_bca", gateway_txn: "pr-db" }),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: xenditPr() },
  });

  assert.equal((await handleWebhook("XENDIT", xenditCaptureBody(), {}, deps)).status, 200);
  assert.deepEqual(gatewayCalls, ["https://api.xendit.co/v3/payment_requests/pr-db"]);
  assert.deepEqual(settleCalls, [{ p_payment_id: "pay-1", p_amount: 100000, p_txn: "pr-db" }]);
});

test("kode bayar Xendit e-wallet tanpa gateway_txn: jatuh ke data.payment_request_id, bukan data.payment_id", async () => {
  const { deps, gatewayCalls } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow({ method: "ovo", gateway_txn: null }),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: xenditPr({ payment_request_id: "pr-body" }) },
  });

  assert.equal((await handleWebhook("XENDIT", xenditCaptureBody(), {}, deps)).status, 200);
  assert.deepEqual(gatewayCalls, ["https://api.xendit.co/v3/payment_requests/pr-body"]);
});

test("kode bayar Xendit kartu: callback invoice (external_id) diverifikasi ke invoice", async () => {
  const { deps, gatewayCalls, settleCalls } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow({ method: "card", gateway_txn: "inv-db" }),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: { id: "inv-db", external_id: REF, status: "PAID", amount: 100000 } },
  });

  const body = { id: "inv-body", external_id: REF, status: "PAID", amount: 100000 };
  assert.equal((await handleWebhook("XENDIT", body, {}, deps)).status, 200);
  assert.deepEqual(gatewayCalls, ["https://api.xendit.co/v2/invoices/inv-db"]);
  assert.equal(settleCalls.length, 1);
});

test("kode bayar Xendit QRIS: memakai qr id dari gateway_txn bila ada", async () => {
  const { deps, gatewayCalls, settleCalls } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow({ method: "qris", gateway_txn: "qr_db" }),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: { data: [{ id: "qrpy_1", status: "SUCCEEDED", amount: 100000, reference_id: REF }] } },
  });

  const res = await handleWebhook("XENDIT", xenditBody({ qr_id: "qr_body", reference_id: REF }), {}, deps);
  assert.equal(res.status, 200);
  assert.deepEqual(gatewayCalls, ["https://api.xendit.co/qr_codes/qr_db/payments"]);
  assert.equal(settleCalls.length, 1);
});

test("kode bayar Xendit QRIS hasil backfill (gateway_txn null): memakai data.qr_id di body", async () => {
  const { deps, gatewayCalls } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow({ method: "qris", gateway_txn: null }),
    credential: VALID_CREDENTIAL,
    gateway: { status: 200, body: { data: [{ id: "qrpy_1", status: "SUCCEEDED", amount: 100000, reference_id: REF }] } },
  });

  assert.equal((await handleWebhook("XENDIT", xenditBody({ qr_id: "qr_body", reference_id: REF }), {}, deps)).status, 200);
  assert.deepEqual(gatewayCalls, ["https://api.xendit.co/qr_codes/qr_body/payments"]);
});

test("kode bayar Xendit: payment.failure tidak memanggil API dan tidak settle", async () => {
  const { deps, gatewayCalls, settleCalls } = makeDeps({
    booking: pendingBooking(),
    payment: paymentRow({ method: "va_bca", gateway_txn: "pr-db" }),
    credential: VALID_CREDENTIAL,
  });

  const body = { event: "payment.failure", data: { reference_id: REF, status: "FAILED", payment_request_id: "pr-db" } };
  assert.equal((await handleWebhook("XENDIT", body, {}, deps)).status, 200);
  assert.equal(gatewayCalls.length, 0);
  assert.equal(settleCalls.length, 0);
});
