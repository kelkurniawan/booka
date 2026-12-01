// Tes handler POST /api/pesanan/[token]/bayar: validasi metode, ketersediaan, dan bentuk jawaban.
import assert from "node:assert/strict";
import { before, test } from "node:test";

import { fakeClient } from "@/lib/testing/fake-supabase";

import type { handlePay as HandlePay } from "./route";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "anon";

let handlePay: typeof HandlePay;
before(async () => {
  ({ handlePay } = await import("./route"));
});

const TOKEN = "b".repeat(48);
const booking = {
  id: "b1", merchant_id: "m1", status: "PENDING", expires_at: "2030-01-01T00:00:00.000Z", amount_due_now: "50000",
  customer_name: "Budi", customer_whatsapp: "081234567890", service_name: "Potong rambut",
};
const limits = [
  { provider: "MIDTRANS", method: "qris", min_amount: 1500, max_amount: 10_000_000 },
  { provider: "MIDTRANS", method: "va_bca", min_amount: 10_000, max_amount: 50_000_000 },
];
const view = { paymentId: "p1", method: "va_bca", status: "PENDING", display: { kind: "va", bank: "bca", number: "123" }, expiresAt: "2030-01-01T00:00:00.000Z", amount: 50000 };

function run(token: string, body: unknown, opts: { row?: unknown; methods?: string[]; result?: unknown } = {}) {
  const f = fakeClient({
    bookings: { data: opts.row === undefined ? booking : opts.row },
    merchant_settings: { data: { payment_methods: opts.methods ?? ["qris", "va_bca"], default_payment_method: null, unavailable_methods: [] } },
    payment_method_limits: { data: limits },
  });
  const calls: Record<string, unknown>[] = [];
  const res = handlePay(token, body, {
    createClient: () => f.client as never,
    findProvider: async () => "MIDTRANS",
    startPayment: async (_admin, input) => {
      calls.push(input);
      return (opts.result ?? { ok: true, payment: view }) as never;
    },
  });
  return { res, calls };
}

test("token salah -> 404 not_found", async () => {
  const { res, calls } = run("xyz", { method: "qris" });
  const r = await res;
  assert.equal(r.status, 404);
  assert.equal((await r.json()).code, "not_found");
  assert.equal(calls.length, 0);
});

test("body tanpa metode atau metode di luar katalog -> 400 invalid_body", async () => {
  for (const body of [null, {}, { method: "bitcoin" }, { method: 1 }]) {
    const { res, calls } = run(TOKEN, body);
    const r = await res;
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal((await r.json()).code, "invalid_body");
    assert.equal(calls.length, 0);
  }
});

test("booking tidak ditemukan -> 404", async () => {
  const r = await run(TOKEN, { method: "qris" }, { row: null }).res;
  assert.equal(r.status, 404);
});

test("booking bukan PENDING -> 409 BK113 tanpa memulai pembayaran", async () => {
  const { res, calls } = run(TOKEN, { method: "qris" }, { row: { ...booking, status: "CONFIRMED" } });
  const r = await res;
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, "BK113");
  assert.equal(calls.length, 0);
});

test("metode tidak tersedia -> 409 BK109 tanpa RPC", async () => {
  const { res, calls } = run(TOKEN, { method: "va_bri" });
  const r = await res;
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "Metode pembayaran ini tidak tersedia. Pilih metode lain.", code: "BK109" });
  assert.equal(calls.length, 0);
});

test("sukses -> 200 { ok, payment }, input dari booking", async () => {
  const { res, calls } = run(TOKEN, { method: "va_bca" });
  const r = await res;
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, payment: view });
  assert.equal(calls.length, 1);
  const input = calls[0];
  assert.equal(input.bookingId, "b1");
  assert.equal(input.merchantId, "m1");
  assert.equal(input.method, "va_bca");
  assert.equal(input.provider, "MIDTRANS");
  assert.equal(input.customerPhone, "081234567890");
  assert.equal(input.customerName, "Budi");
  assert.equal(input.accessToken, TOKEN);
  assert.equal(input.serviceName, "Potong rambut");
  // Tenggat dipendekkan ke paling lama 15 menit dari sekarang.
  assert.ok(Date.parse(input.holdUntil as string) <= Date.now() + 15 * 60 * 1000 + 1000);
});

test("gagal -> status dan { error, code } dari layanan", async () => {
  const r = await run(TOKEN, { method: "qris" }, { result: { ok: false, status: 503, code: "BUSY", message: "Sedang ramai, coba lagi sebentar." } }).res;
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: "Sedang ramai, coba lagi sebentar.", code: "BUSY" });
});
