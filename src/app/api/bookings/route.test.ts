// Tes handler POST /api/bookings: pemetaan error RPC lapangan dan argumen create_booking.
import assert from "node:assert/strict";
import { before, test } from "node:test";

import { fakeClient } from "@/lib/testing/fake-supabase";

import type { handleBooking as HandleBooking } from "./route";

let handleBooking: typeof HandleBooking;
before(async () => {
  ({ handleBooking } = await import("./route"));
});

const SERVICE = "22222222-2222-4222-8222-222222222222";
const COURT = "33333333-3333-4333-8333-333333333333";
const body = {
  username: "padel", serviceId: SERVICE, startUtc: "2030-01-07T10:00:00.000Z",
  customer_name: "Budi", customer_whatsapp: "081234567890", courtId: COURT, durationMinutes: 90,
};
const post = (b: unknown, headers?: HeadersInit) =>
  new Request("http://localhost/api/bookings", { method: "POST", body: JSON.stringify(b), headers });

type StartPayment = NonNullable<Parameters<typeof HandleBooking>[1]>["startPayment"];

function run(
  b: unknown,
  rpcError?: { code: string },
  bookingRow?: Record<string, unknown>,
  opts: {
    headers?: HeadersInit;
    provider?: "MIDTRANS" | null;
    methods?: string[];
    defaultMethod?: string | null;
    startPayment?: StartPayment;
  } = {},
) {
  const tables = {
    merchants: { data: { id: "m1" } },
    services: { data: { id: SERVICE } },
    ad_links: { data: null },
    bookings: { data: null },
    merchant_settings: {
      data: { payment_methods: opts.methods ?? ["qris"], default_payment_method: opts.defaultMethod ?? null, unavailable_methods: [] },
    },
    payment_method_limits: { data: LIMITS },
  } as Record<string, { data: unknown }>;
  const f = fakeClient(
    tables,
    {
      check_booking_rate_limit: () => ({ data: true }),
      create_booking: () => (rpcError ? { data: null, error: rpcError } : { data: bookingRow ? [bookingRow] : [] }),
      // Kode hidup milik booking ini: hanya dipakai tes replay lewat startBookingPayment asli.
      start_booking_payment: () => ({
        data: [{ payment_id: "p1", reference: "bkp_b1_1", status: "PENDING", amount: 50000, display: { kind: "qr", qrString: "QR-LAMA" }, expires_at: "2030-01-07T09:15:00.000Z", superseded: [] }],
      }),
    },
  );
  const scheduled: unknown[] = [];
  const payCalls: Record<string, unknown>[] = [];
  const res = handleBooking(post(b, opts.headers), {
    createClient: () => f.client as never,
    findProvider: async () => opts.provider ?? null,
    schedule: (t) => scheduled.push(t),
    ipHash: () => "h",
    startPayment: async (admin, input, deps) => {
      payCalls.push(input);
      return opts.startPayment ? opts.startPayment(admin, input, deps) : { ok: true, payment: QR_VIEW };
    },
  });
  return { f, res, scheduled, payCalls, tables };
}

const LIMITS = [
  { provider: "MIDTRANS", method: "qris", min_amount: 1500, max_amount: 10_000_000 },
  { provider: "MIDTRANS", method: "va_bca", min_amount: 10_000, max_amount: 50_000_000 },
];
const QR_VIEW = {
  paymentId: "p1", method: "qris" as const, status: "PENDING" as const, display: { kind: "qr" as const, qrString: "QR-BARU" },
  expiresAt: "2030-01-07T09:15:00.000Z", amount: 50000,
};
const PENDING_ROW = {
  id: "b1", status: "PENDING", access_token: "tok", pixel_event_id: "px", amount_due_now: "50000",
  amount_due_on_site: "175000", payment_url: null, expires_at: "2030-01-07T09:15:00.000Z",
  customer_name: "Budi", customer_whatsapp: "081234567890", service_name: "Padel",
};
const failWith = (code: string, status = 409): StartPayment => async () => ({ ok: false, status, code, message: `pesan ${code}` });

test("courtId dan durationMinutes diteruskan sebagai p_court_id dan p_duration_minutes", async () => {
  const { f, res } = run(body, { code: "BK070" });
  await res;
  const call = f.rpcCalls.find((c) => c.name === "create_booking")!;
  assert.equal(call.args.p_court_id, COURT);
  assert.equal(call.args.p_duration_minutes, 90);
  assert.equal(call.args.p_merchant_id, "m1");
});

test("Mana saja (courtId null) dan layanan biasa: kedua argumen null", async () => {
  const { f, res } = run({ ...body, courtId: null, durationMinutes: null }, { code: "BK070" });
  await res;
  const call = f.rpcCalls.find((c) => c.name === "create_booking")!;
  assert.equal(call.args.p_court_id, null);
  assert.equal(call.args.p_duration_minutes, null);
});

test("error RPC lapangan menjadi status, code, dan pesan yang benar", async () => {
  const cases: [string, number, string][] = [
    ["BK070", 409, "Lapangan yang dipilih tidak tersedia. Pilih lapangan lain atau Mana saja."],
    ["BK071", 422, "Lama main tidak valid untuk layanan ini."],
    ["BK072", 409, "Semua lapangan penuh untuk lama main ini di tanggal ini. Coba lama main lebih singkat atau pilih tanggal lain."],
    ["23P01", 409, "Jam tersebut baru saja dipesan orang lain, silakan pilih jadwal lain."],
  ];
  for (const [code, status, message] of cases) {
    const r = await run(body, { code }).res;
    assert.equal(r.status, status, code);
    assert.deepEqual(await r.json(), { error: message, code });
  }
});

test("error tak dikenal -> 500 generik tanpa code dan tanpa teks mentah", async () => {
  const r = await run(body, { code: "PGRST202" }).res;
  assert.equal(r.status, 500);
  const json = await r.json();
  assert.equal(json.error, "Gagal membuat booking, silakan coba lagi.");
  assert.equal(json.code, undefined);
});

test("sukses (CONFIRMED): 201, notifikasi dijadwalkan, tanpa charge", async () => {
  const { res, scheduled } = run(body, undefined, {
    id: "b1", status: "CONFIRMED", access_token: "tok", pixel_event_id: "px", amount_due_now: "0", amount_due_on_site: "225000",
  });
  const r = await res;
  assert.equal(r.status, 201);
  const json = await r.json();
  assert.equal(json.bookingId, "b1");
  assert.equal(json.value, 225000);
  assert.equal(scheduled.length, 1);
});

test("body rusak -> 400; layanan tidak aktif -> 404; durasi di luar batas -> 400", async () => {
  const bad = await handleBooking(new Request("http://localhost/api/bookings", { method: "POST", body: "{" }));
  assert.equal(bad.status, 400);
  assert.equal((await run({ ...body, durationMinutes: 10 }).res).status, 400);
  const f = fakeClient({ merchants: { data: { id: "m1" } }, services: { data: null } });
  const r = await handleBooking(post(body), {
    createClient: () => f.client as never, findProvider: async () => null, schedule: () => {}, ipHash: () => "h",
    startPayment: async () => { throw new Error("tidak boleh"); },
  });
  assert.equal(r.status, 404);
});

test("NUL atau karakter kontrol di nama/catatan -> 400 validasi, create_booking tidak dipanggil", async () => {
  for (const over of [
    { customer_name: "Bu\u0000di" },
    { customer_name: "Bu\tdi" },
    { customerNote: "catatan\u0000" },
    { customerNote: "a\u0007b" },
  ]) {
    const { f, res } = run({ ...body, ...over });
    const r = await res;
    assert.equal(r.status, 400, JSON.stringify(over));
    assert.equal((await r.json()).error, "Data booking tidak valid");
    assert.equal(f.rpcCalls.some((c) => c.name === "create_booking"), false);
  }
});

test("catatan multi-baris dengan tab tetap diterima", async () => {
  const { f, res } = run({ ...body, customerNote: "baris 1\n\tbaris 2" }, { code: "BK070" });
  await res;
  assert.equal(f.rpcCalls.find((c) => c.name === "create_booking")!.args.p_customer_note, "baris 1\n\tbaris 2");
});

const KEY = "0b5b3c1e-8a7d-4f62-9e3a-2c1d0f9a8b7c";

test("header Idempotency-Key UUID diteruskan sebagai p_idempotency_key", async () => {
  const { f, res } = run(body, { code: "BK070" }, undefined, { headers: { "Idempotency-Key": KEY } });
  await res;
  assert.equal(f.rpcCalls.find((c) => c.name === "create_booking")!.args.p_idempotency_key, KEY);
});

test("header Idempotency-Key rusak atau tidak ada menjadi null", async () => {
  for (const headers of [{ "Idempotency-Key": "bukan-uuid" }, { "Idempotency-Key": `${KEY}x` }, {}] as Record<string, string>[]) {
    const { f, res } = run(body, { code: "BK070" }, undefined, { headers });
    await res;
    assert.equal(f.rpcCalls.find((c) => c.name === "create_booking")!.args.p_idempotency_key, null, JSON.stringify(headers));
  }
});

test("merchant {qris}: charge QRIS, payment_url tetap diisi (perilaku lama) plus payment", async () => {
  const { res, payCalls, f } = run(body, undefined, PENDING_ROW, { provider: "MIDTRANS" });
  const r = await res;
  assert.equal(r.status, 201);
  const json = await r.json();
  assert.equal(json.payment_url, "QR-BARU");
  assert.deepEqual(json.payment, QR_VIEW);
  assert.equal(json.expires_at, "2030-01-07T09:15:00.000Z");
  assert.equal(json.bookingUrl, "/pesanan/tok");
  assert.equal(json.value, 225000);
  assert.equal(payCalls.length, 1);
  assert.equal(payCalls[0].method, "qris");
  assert.equal(payCalls[0].customerPhone, "081234567890");
  assert.equal(payCalls[0].accessToken, "tok");
  assert.equal(f.updates.length, 0);
});

test("metode non-QRIS: payment ada, payment_url tidak diisi", async () => {
  const vaView = { ...QR_VIEW, method: "va_bca" as const, display: { kind: "va" as const, bank: "bca", number: "123" } };
  const { res, payCalls } = run(body, undefined, PENDING_ROW, {
    provider: "MIDTRANS", methods: ["qris", "va_bca"], defaultMethod: "va_bca",
    startPayment: async () => ({ ok: true, payment: vaView }),
  });
  const json = await (await res).json();
  assert.equal(payCalls[0].method, "va_bca");
  assert.deepEqual(json.payment, vaView);
  assert.equal(json.payment_url, undefined);
});

test("dua metode tanpa default: 201 tanpa charge dan tanpa payment", async () => {
  const { res, payCalls, f } = run(body, undefined, PENDING_ROW, { provider: "MIDTRANS", methods: ["qris", "va_bca"] });
  const r = await res;
  assert.equal(r.status, 201);
  const json = await r.json();
  assert.equal(json.payment, undefined);
  assert.equal(json.payment_url, undefined);
  assert.equal(json.bookingUrl, "/pesanan/tok");
  assert.equal(payCalls.length, 0);
  assert.equal(f.updates.length, 0);
});

test("charge gagal dengan dua metode: booking tidak dibatalkan, 201 tanpa payment", async () => {
  const { res, f } = run(body, undefined, PENDING_ROW, {
    provider: "MIDTRANS", methods: ["qris", "va_bca"], defaultMethod: "qris", startPayment: failWith("GATEWAY", 502),
  });
  const r = await res;
  assert.equal(r.status, 201);
  assert.equal((await r.json()).payment, undefined);
  assert.equal(f.updates.length, 0);
});

test("charge gagal dengan satu metode: booking dibatalkan, galat diteruskan", async () => {
  const { res, f } = run(body, undefined, PENDING_ROW, { provider: "MIDTRANS", startPayment: failWith("GATEWAY", 502) });
  const r = await res;
  assert.equal(r.status, 502);
  assert.deepEqual(await r.json(), { error: "pesan GATEWAY", code: "GATEWAY" });
  assert.equal(f.updates.length, 1);
  assert.equal(f.updates[0].table, "bookings");
  assert.equal(f.updates[0].values.status, "CANCELLED");
});

test("BK111, BK113, BUSY dengan satu metode: booking tidak dibatalkan", async () => {
  for (const [code, status] of [["BK111", 409], ["BK113", 409], ["BUSY", 503]] as const) {
    const { res, f } = run(body, undefined, PENDING_ROW, { provider: "MIDTRANS", startPayment: failWith(code, status) });
    const r = await res;
    assert.equal(r.status, status, code);
    assert.equal((await r.json()).code, code);
    assert.equal(f.updates.length, 0, code);
  }
});

test("replay booking PENDING dengan kode hidup: kode lama dikembalikan tanpa memanggil gateway", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:54321";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "anon";
  const { startBookingPayment } = await import("@/lib/payments/booking-payment");
  let gatewayCalls = 0;
  const fakeDeps = {
    getAdapter: () => { gatewayCalls++; throw new Error("gateway tidak boleh dipanggil"); },
    loadMerchantCredential: async () => { gatewayCalls++; return null; },
    schedule: () => {},
  };
  const { res, f } = run(body, undefined, { ...PENDING_ROW, payment_url: "QR-LAMA" }, {
    headers: { "Idempotency-Key": KEY },
    provider: "MIDTRANS",
    startPayment: (admin, input) => startBookingPayment(admin, input, fakeDeps as never),
  });
  const r = await res;
  assert.equal(r.status, 201);
  const json = await r.json();
  assert.equal(json.payment_url, "QR-LAMA");
  assert.equal(json.bookingId, "b1");
  assert.equal(json.expires_at, "2030-01-07T09:15:00.000Z");
  assert.equal(json.value, 225000);
  assert.equal(gatewayCalls, 0);
  assert.equal(f.updates.length, 0);
});

test("BK109 satu metode, jaring pengaman QRIS kini tersedia: tidak dibatalkan, 201 tanpa payment", async () => {
  let tables: Record<string, { data: unknown }> = {};
  const r = run(body, undefined, PENDING_ROW, {
    provider: "MIDTRANS", methods: ["va_bca"],
    startPayment: async () => {
      // Seperti mark_method_unavailable setelah gateway menjawab kanal belum aktif.
      tables.merchant_settings = { data: { payment_methods: ["va_bca"], default_payment_method: null, unavailable_methods: ["va_bca"] } };
      return { ok: false, status: 409, code: "BK109", message: "pesan BK109" };
    },
  });
  tables = r.tables;
  const res = await r.res;
  assert.equal(r.payCalls[0].method, "va_bca");
  assert.equal(res.status, 201);
  const json = await res.json();
  assert.equal(json.bookingUrl, "/pesanan/tok");
  assert.equal(json.payment, undefined);
  assert.equal(r.f.updates.length, 0);
});

test("BK109 satu metode tanpa metode pengganti: booking dibatalkan", async () => {
  const r = run(body, undefined, PENDING_ROW, { provider: "MIDTRANS", startPayment: failWith("BK109") });
  const res = await r.res;
  assert.equal(res.status, 409);
  assert.equal(r.f.updates[0]?.values.status, "CANCELLED");
});

test("tidak ada metode untuk nominal ini: booking dibatalkan, 409 BK110, tanpa charge", async () => {
  // Rp500 di bawah minimum QRIS Rp1.500, jadi jaring pengaman pun tidak berlaku.
  const r = run(body, undefined, { ...PENDING_ROW, amount_due_now: "500" }, { provider: "MIDTRANS" });
  const res = await r.res;
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: "Nominal pesanan di luar batas metode ini. Pilih metode lain.", code: "BK110" });
  assert.equal(r.payCalls.length, 0);
  assert.equal(r.f.updates[0]?.values.status, "CANCELLED");
});

test("nominal dalam rentang: booking tidak dibatalkan karena metode kosong", async () => {
  const r = run(body, undefined, PENDING_ROW, { provider: "MIDTRANS" });
  const res = await r.res;
  assert.equal(res.status, 201);
  assert.equal(r.payCalls.length, 1);
  assert.equal(r.f.updates.length, 0);
});

const CONFIRMED_ROW = { id: "b1", status: "CONFIRMED", access_token: "t", amount_due_now: 0, amount_due_on_site: 0 };

test("locale body id/en diteruskan sebagai p_locale; nilai asing atau kosong menjadi null", async () => {
  for (const [locale, expected] of [["en", "en"], ["id", "id"], ["fr", null], [42, null], [undefined, null]] as const) {
    const { f, res } = run({ ...body, locale }, undefined, CONFIRMED_ROW);
    assert.equal((await res).status, 201, String(locale));
    assert.equal(f.rpcCalls.find((c) => c.name === "create_booking")!.args.p_locale, expected, String(locale));
  }
});

test("galat yang sama: id byte-identik, en diterjemahkan, status dan code tetap", async () => {
  const idText = "Semua lapangan penuh untuk lama main ini di tanggal ini. Coba lama main lebih singkat atau pilih tanggal lain.";
  const id = await run({ ...body, locale: "id" }, { code: "BK072" }).res;
  assert.deepEqual(await id.json(), { error: idText, code: "BK072" });
  const en = await run({ ...body, locale: "en" }, { code: "BK072" }).res;
  assert.equal(en.status, id.status);
  const json = await en.json();
  assert.equal(json.code, "BK072");
  assert.notEqual(json.error, idText);
  assert.match(json.error, /court/i);
});

test("tanpa locale di body: galat memakai cookie lalu Accept-Language; locale asing jatuh ke id", async () => {
  const cookie = await run(body, { code: "23P01" }, undefined, { headers: { cookie: "NEXT_LOCALE=en" } }).res;
  assert.equal((await cookie.json()).error, "That time was just booked by someone else. Please choose another time.");
  const bad = await handleBooking(
    new Request("http://localhost/api/bookings", { method: "POST", body: "{", headers: { "accept-language": "en-US" } }),
  );
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, "The request body must be valid JSON");
  const foreign = await run({ ...body, locale: "fr" }, { code: "23P01" }).res;
  assert.equal((await foreign.json()).error, "Jam tersebut baru saja dipesan orang lain, silakan pilih jadwal lain.");
});
