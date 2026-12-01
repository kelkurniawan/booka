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

/**
 * Admin client palsu -- meniru persis chain `.from("bookings").select(...)
 * .eq().eq().maybeSingle()` dan `.from("bookings").update(...).eq().eq()`
 * yang dipakai route.ts (lihat tipe `WebhookAdminClient` di sana). Mencatat
 * setiap panggilan `update()` (jumlah + argumen `.eq()`-nya) supaya test
 * bisa menegaskan "nol panggilan UPDATE" atau "UPDATE ini harus memuat
 * .eq('status','PENDING')" tanpa menyentuh Supabase sungguhan.
 */
function createFakeAdmin(booking: BookingLookupRow | null, cancelDuringVerify = false) {
  const updateCalls: { values: Record<string, unknown>; eqCalls: [string, string][] }[] = [];

  const admin = {
    from(_table: "bookings") {
      return {
        select(_columns: string) {
          return {
            eq(_c1: string, _v1: string) {
              return {
                eq(_c2: string, _v2: string) {
                  return {
                    async maybeSingle() {
                      return { data: booking, error: null as unknown };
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
  };

  return { admin, updateCalls };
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
}) {
  const { admin, updateCalls } = createFakeAdmin(params.booking, params.cancelDuringVerify);
  const gatewayCalls: string[] = [];
  const gateway = params.gateway ?? { status: 200, body: midtransGatewayStatus() };
  const paidNotifications: string[] = [];
  const paidEvents: string[] = [];
  const deps: WebhookDeps = {
    createAdminClient: () => admin as unknown as ReturnType<WebhookDeps["createAdminClient"]>,
    loadMerchantCredential: async () => params.credential,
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
  return { deps, updateCalls, paidNotifications, paidEvents, gatewayCalls };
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
