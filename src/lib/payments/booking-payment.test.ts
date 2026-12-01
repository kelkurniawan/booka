// Tes startBookingPayment: klien palsu dan adapter palsu, tanpa gateway sungguhan.
import assert from "node:assert/strict";
import { before, test } from "node:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import { fakeClient, type FakeResult } from "@/lib/testing/fake-supabase";
import type { Database } from "@/types/database";

import type * as BookingPayment from "./booking-payment";
import type { PaymentMethod } from "./methods";
import type { ChargeParams, CancelParams } from "./types";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "anon";
process.env.NEXT_PUBLIC_APP_URL ??= "https://marky.test";

let mod: typeof BookingPayment;
let ChargeRejectedError: typeof import("./errors").ChargeRejectedError;
before(async () => {
  mod = await import("./booking-payment");
  ({ ChargeRejectedError } = await import("./errors"));
});

const TOKEN = "a".repeat(48);
const input = {
  bookingId: "b1",
  merchantId: "m1",
  method: "qris" as PaymentMethod,
  provider: "MIDTRANS" as const,
  holdUntil: "2030-01-01T00:15:00.000Z",
  customerName: "Budi",
  customerPhone: "081234567890",
  accessToken: TOKEN,
  serviceName: "Potong rambut",
};

const startRow = (over: Record<string, unknown> = {}) => ({
  payment_id: "p2",
  reference: "bkp_b1_2",
  status: "CREATING",
  amount: 50000,
  display: null,
  expires_at: "2030-01-01T00:15:00.000Z",
  superseded: [],
  ...over,
});

function setup(opts: {
  start?: () => FakeResult;
  complete?: () => FakeResult;
  charge?: (p: ChargeParams) => Promise<unknown>;
  cancel?: (p: CancelParams) => Promise<"CANCELLED" | "UNSUPPORTED">;
  environment?: "SANDBOX" | "PRODUCTION";
  isDemo?: (merchantId: string) => boolean;
  env?: Record<string, string | undefined>;
} = {}) {
  const f = fakeClient(
    { payment_connections: { data: null } },
    {
      start_booking_payment: opts.start ?? (() => ({ data: [startRow()] })),
      complete_booking_payment: opts.complete ?? (() => ({ data: true })),
      fail_booking_payment: () => ({ data: null }),
      mark_method_unavailable: () => ({ data: null }),
    },
  );
  const charges: ChargeParams[] = [];
  const cancels: CancelParams[] = [];
  const tasks: (() => unknown)[] = [];
  const adapter = {
    createCharge: async (p: ChargeParams) => {
      charges.push(p);
      if (opts.charge) return opts.charge(p);
      return { provider: "MIDTRANS", reference: p.reference, transactionId: "tx2", display: { kind: "qr", qrString: "QR-BARU" } };
    },
    cancelCharge: async (p: CancelParams) => {
      cancels.push(p);
      return opts.cancel ? opts.cancel(p) : "CANCELLED";
    },
  };
  const deps = {
    getAdapter: () => adapter as never,
    loadMerchantCredential: async () => ({ environment: opts.environment ?? ("PRODUCTION" as const), credential: "Mid-server-x", webhookToken: null }),
    isDemoMerchant: async (id: string) => opts.isDemo?.(id) ?? false,
    env: opts.env,
    schedule: (t: () => unknown) => void tasks.push(t),
  };
  const run = (over: Partial<typeof input> = {}) =>
    mod.startBookingPayment(f.client as unknown as SupabaseClient<Database>, { ...input, ...over }, deps as never);
  const rpcNames = () => f.rpcCalls.map((c) => c.name);
  return { f, charges, cancels, tasks, run, rpcNames };
}

test("PENDING dipakai ulang tanpa panggilan gateway", async () => {
  const s = setup({ start: () => ({ data: [startRow({ status: "PENDING", display: { kind: "qr", qrString: "QR-LAMA" } })] }) });
  const r = await s.run();
  assert.deepEqual(r, {
    ok: true,
    payment: { paymentId: "p2", method: "qris", status: "PENDING", display: { kind: "qr", qrString: "QR-LAMA" }, expiresAt: "2030-01-01T00:15:00.000Z", amount: 50000 },
  });
  assert.equal(s.charges.length, 0);
  assert.deepEqual(s.rpcNames(), ["start_booking_payment"]);
});

test("PENDING hasil backfill (display tanpa kind) dibaca sebagai QR", async () => {
  const s = setup({ start: () => ({ data: [startRow({ status: "PENDING", display: { qrString: "QR-BACKFILL" } })] }) });
  const r = await s.run();
  assert.equal(r.ok && r.payment.display.kind === "qr" && r.payment.display.qrString, "QR-BACKFILL");
});

test("argumen start_booking_payment", async () => {
  const s = setup();
  await s.run({ method: "va_bca" });
  assert.deepEqual(s.f.rpcCalls[0], {
    name: "start_booking_payment",
    args: { p_booking_id: "b1", p_method: "va_bca", p_provider: "MIDTRANS", p_hold_until: input.holdUntil },
  });
});

test("CREATING: createCharge sekali lalu complete, kode lama dibatalkan lewat schedule", async () => {
  const s = setup({
    start: () => ({
      data: [startRow({ superseded: [{ payment_id: "p1", reference: "bkp_b1_1", method: "gopay", provider: "MIDTRANS", gateway_txn: "tx1" }] })],
    }),
  });
  const r = await s.run({ method: "va_bca" });
  assert.equal(s.charges.length, 1);
  const c = s.charges[0];
  assert.equal(c.reference, "bkp_b1_2");
  assert.equal(c.method, "va_bca");
  assert.equal(c.amount, 50000);
  assert.equal(c.expiresAt, "2030-01-01T00:15:00.000Z");
  assert.equal(c.customerPhone, "081234567890");
  assert.equal(c.customerName, "Budi");
  assert.equal(c.returnUrl, `https://marky.test/pesanan/${TOKEN}`);
  assert.equal(c.description, "Booking Potong rambut");
  const complete = s.f.rpcCalls.find((x) => x.name === "complete_booking_payment")!;
  assert.deepEqual(complete.args, { p_payment_id: "p2", p_display: { kind: "qr", qrString: "QR-BARU" }, p_txn: "tx2" });
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.payment.method, "va_bca");

  // Pembatalan kode lama hanya setelah respons (after()).
  assert.equal(s.cancels.length, 0);
  assert.equal(s.tasks.length, 1);
  await s.tasks[0]();
  assert.deepEqual(s.cancels, [{ reference: "bkp_b1_1", transactionId: "tx1", method: "gopay", environment: "PRODUCTION", credential: "Mid-server-x" }]);
});

test("pembatalan kode lama yang gagal hanya dicatat", async () => {
  const s = setup({
    start: () => ({ data: [startRow({ superseded: [{ payment_id: "p1", reference: "bkp_b1_1", method: "qris", provider: "MIDTRANS", gateway_txn: null }] })] }),
    cancel: async () => {
      throw new Error("jaringan");
    },
  });
  const r = await s.run();
  assert.equal(r.ok, true);
  await s.tasks[0]();
});

test("complete false: kode baru dibatalkan, BK113", async () => {
  const s = setup({ complete: () => ({ data: false }) });
  const r = await s.run();
  assert.equal(s.cancels.length, 1);
  assert.equal(s.cancels[0].reference, "bkp_b1_2");
  assert.equal(s.cancels[0].transactionId, "tx2");
  assert.deepEqual(r, { ok: false, status: 409, code: "BK113", message: "Booking ini tidak sedang menunggu pembayaran." });
});

test("complete false dan pembatalan gagal: tetap BK113", async () => {
  const s = setup({
    complete: () => ({ data: false }),
    cancel: async () => {
      throw new Error("jaringan");
    },
  });
  const r = await s.run();
  assert.equal(!r.ok && r.code, "BK113");
});

test("kanal belum aktif (non-QRIS): mark_method_unavailable, BK109, tanpa recordChargeRejection", async () => {
  const s = setup({
    charge: async () => {
      throw new ChargeRejectedError("MIDTRANS", "ditolak", "Payment channel is not activated", "402");
    },
  });
  const r = await s.run({ method: "va_bca" });
  assert.deepEqual(r, { ok: false, status: 409, code: "BK109", message: "Metode pembayaran ini tidak tersedia. Pilih metode lain." });
  assert.deepEqual(s.f.rpcCalls.find((x) => x.name === "fail_booking_payment")!.args, { p_payment_id: "p2" });
  assert.deepEqual(s.f.rpcCalls.find((x) => x.name === "mark_method_unavailable")!.args, { p_merchant_id: "m1", p_method: "va_bca" });
  assert.equal(s.f.updates.some((u) => u.table === "payment_connections"), false);
});

test("kanal belum aktif pada QRIS: perilaku lama (recordChargeRejection, 502), tanpa mark_method_unavailable", async () => {
  const s = setup({
    charge: async () => {
      throw new ChargeRejectedError("MIDTRANS", "ditolak", "Payment channel is not activated", "402");
    },
  });
  const r = await s.run();
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 502);
  assert.equal(!r.ok && r.code, "GATEWAY");
  assert.match(!r.ok ? r.message : "", /QRIS/);
  assert.equal(s.rpcNames().includes("mark_method_unavailable"), false);
  assert.equal(s.rpcNames().includes("fail_booking_payment"), true);
  assert.equal(s.f.updates.some((u) => u.table === "payment_connections" && "last_charge_error" in u.values), true);
});

test("penolakan lain pada VA: recordChargeRejection, pesan memakai nama metode", async () => {
  const s = setup({
    charge: async () => {
      throw new ChargeRejectedError("MIDTRANS", "ditolak", "Access denied", "401");
    },
  });
  const r = await s.run({ method: "va_bca" });
  assert.equal(!r.ok && r.status, 502);
  assert.match(!r.ok ? r.message : "", /BCA Virtual Account/);
  assert.doesNotMatch(!r.ok ? r.message : "", /QRIS/);
  assert.equal(s.rpcNames().includes("mark_method_unavailable"), false);
  assert.equal(s.f.updates.some((u) => u.table === "payment_connections"), true);
});

test("galat jaringan: kode dibatalkan lewat referensi, lalu fail_booking_payment, 502 generik", async () => {
  let failedBeforeCancel: boolean | null = null;
  const s = setup({
    charge: async () => {
      throw new Error("fetch failed");
    },
    cancel: async () => {
      failedBeforeCancel = s.rpcNames().includes("fail_booking_payment");
      return "CANCELLED";
    },
  });
  const r = await s.run();
  assert.deepEqual(r, { ok: false, status: 502, code: "GATEWAY", message: "Gagal membuat kode pembayaran, silakan coba lagi." });
  assert.deepEqual(s.cancels, [{ reference: "bkp_b1_2", transactionId: null, method: "qris", environment: "PRODUCTION", credential: "Mid-server-x" }]);
  assert.equal(failedBeforeCancel, false);
  assert.equal(s.rpcNames().includes("fail_booking_payment"), true);
  assert.equal(s.f.updates.length, 0);
});

test("galat jaringan dan pembatalan gagal: hanya dicatat, tetap fail_booking_payment", async () => {
  const s = setup({
    charge: async () => {
      throw new Error("timeout");
    },
    cancel: async () => {
      throw new Error("jaringan");
    },
  });
  const r = await s.run();
  assert.equal(!r.ok && r.code, "GATEWAY");
  assert.equal(s.rpcNames().includes("fail_booking_payment"), true);
});

test("penolakan gateway tidak memicu pembatalan (kode tidak pernah dibuat)", async () => {
  const s = setup({
    charge: async () => {
      throw new ChargeRejectedError("MIDTRANS", "ditolak", "Access denied", "401");
    },
  });
  await s.run();
  assert.equal(s.cancels.length, 0);
});

test("kredensial hilang: fail_booking_payment, 502, tanpa gateway", async () => {
  const s = setup();
  const r = await mod.startBookingPayment(
    s.f.client as unknown as SupabaseClient<Database>,
    input,
    { getAdapter: () => { throw new Error("tidak boleh"); }, loadMerchantCredential: async () => null, schedule: () => {} } as never,
  );
  assert.equal(!r.ok && r.status, 502);
  assert.equal(s.rpcNames().includes("fail_booking_payment"), true);
});

test("galat RPC start dipetakan: 55P03 -> 503 BUSY, BK111, BK112; tak dikenal -> 500", async () => {
  const cases: [string, number, string][] = [
    ["55P03", 503, "BUSY"],
    ["BK109", 409, "BK109"],
    ["BK110", 409, "BK110"],
    ["BK111", 409, "BK111"],
    ["BK112", 429, "BK112"],
    ["BK113", 409, "BK113"],
    ["PGRST202", 500, "PAYMENT_FAILED"],
  ];
  for (const [code, status, stable] of cases) {
    const s = setup({ start: () => ({ data: null, error: { code } }) });
    const r = await s.run();
    assert.equal(!r.ok && r.status, status, code);
    assert.equal(!r.ok && r.code, stable, code);
    assert.equal(s.charges.length, 0);
  }
});

test("chargeFailureMessage: QRIS tidak berubah, metode lain memakai labelnya", async () => {
  const { chargeFailureMessage } = await import("./charge-booking");
  const rejected = new ChargeRejectedError("XENDIT", "x", "y");
  assert.match(chargeFailureMessage(rejected), /pembayaran QRIS saat ini/);
  assert.match(chargeFailureMessage(rejected, "ovo"), /pembayaran OVO saat ini/);
  assert.equal(chargeFailureMessage(new Error("x"), "ovo"), "Gagal membuat kode pembayaran, silakan coba lagi.");
});

test("produksi + koneksi SANDBOX: merchant biasa ditolak (BK108) tanpa createCharge, merchant demo menagih", async (t) => {
  t.mock.method(console, "error", () => {});
  const env = { VERCEL_ENV: "production" };
  const regular = setup({ environment: "SANDBOX", env, isDemo: () => false });
  const blocked = await regular.run();
  assert.equal(blocked.ok, false);
  assert.match(!blocked.ok ? blocked.message : "", /belum bisa menerima pembayaran/);
  assert.equal(regular.charges.length, 0);

  const demo = setup({ environment: "SANDBOX", env, isDemo: (id) => id === input.merchantId });
  assert.equal((await demo.run()).ok, true);
  assert.equal(demo.charges.length, 1);
});
