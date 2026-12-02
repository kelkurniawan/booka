import assert from "node:assert/strict";
import test from "node:test";

import { handlePlaceOrder, type PlaceOrderDeps } from "./route";

const QR = "a".repeat(32);
const ID = "87878787-1000-0000-0000-000000000001";
const body = { key: ID, items: [{ id: ID, qty: 1 }], customerName: "Tamu", method: "CASHIER", expectedTotal: 1000 };

function deps(over: Partial<PlaceOrderDeps> = {}) {
  let created = 0;
  const value: PlaceOrderDeps = {
    tableMerchant: async () => "m1",
    allowed: async () => true,
    create: async () => {
      created++;
      return { token: "t".repeat(48), error: null };
    },
    ...over,
  };
  return { value, created: () => created };
}

const run = async (d: PlaceOrderDeps, b: unknown = body, qr = QR) => {
  const res = await handlePlaceOrder(qr, b, "ip", d);
  return { status: res.status, json: await res.json() };
};

test("pesanan valid: 201 dengan token", async () => {
  const { status, json } = await run(deps().value);
  assert.equal(status, 201);
  assert.equal(json.token, "t".repeat(48));
});

test("payload tidak valid: 422 tanpa menyentuh database", async () => {
  const d = deps();
  assert.equal((await run(d.value, { ...body, items: [] })).status, 422);
  assert.equal((await run(d.value, null)).status, 422);
  assert.equal(d.created(), 0);
});

test("QR salah bentuk atau tidak dikenal: 404", async () => {
  assert.equal((await run(deps().value, body, "pendek")).status, 404);
  assert.equal((await run(deps({ tableMerchant: async () => null }).value)).status, 404);
});

test("batas laju: 429", async () => {
  const d = deps({ allowed: async () => false });
  assert.equal((await run(d.value)).status, 429);
  assert.equal(d.created(), 0);
});

test("errcode dipetakan, teks Postgres tidak bocor", async () => {
  const soldOut = deps({ create: async () => ({ token: null, error: { code: "BK091", message: "item_unavailable" } }) });
  const a = await run(soldOut.value);
  assert.equal(a.status, 409);
  assert.equal(a.json.error, "BK091");

  const broken = deps({
    create: async () => ({ token: null, error: { code: "23505", message: 'duplicate key "orders_x"' } }),
  });
  const b = await run(broken.value);
  assert.equal(b.status, 500);
  assert.doesNotMatch(JSON.stringify(b.json), /duplicate|orders_x/);
  // SQLSTATE mentah tidak pernah jadi kode balasan (ZAP R1).
  assert.equal(b.json.error, "ORDER_FAILED");
});

test("NUL atau karakter kontrol di isian teks: 422 BK092 tanpa menyentuh database", async () => {
  const d = deps();
  for (const bad of [
    { ...body, customerName: "Ta\u0000mu" },
    { ...body, customerName: "Ta\nmu" },
    { ...body, note: "pedas\u0000" },
    { ...body, items: [{ id: ID, qty: 1, note: "tanpa\u0001es" }] },
  ]) {
    const { status, json } = await run(d.value, bad);
    assert.equal(status, 422, JSON.stringify(bad));
    assert.equal(json.error, "BK092");
  }
  assert.equal(d.created(), 0);
  // Catatan multi-baris tetap sah.
  assert.equal((await run(d.value, { ...body, note: "pedas\n\tkuah pisah" })).status, 201);
});

test("locale body id/en diteruskan sebagai p_locale; nilai asing menjadi null", async () => {
  for (const [locale, expected] of [["en", "en"], ["id", "id"], ["zh", null], [undefined, null]] as const) {
    let args: Record<string, unknown> = {};
    const d = deps({ create: async (a) => ((args = a), { token: "t".repeat(48), error: null }) });
    assert.equal((await run(d.value, { ...body, locale })).status, 201);
    assert.equal(args.p_locale, expected, String(locale));
  }
});

test("galat yang sama: id byte-identik, en diterjemahkan, kode tetap", async () => {
  const soldOut = deps({ create: async () => ({ token: null, error: { code: "BK091", message: "x" } }) }).value;
  const id = await run(soldOut, { ...body, locale: "id" });
  assert.deepEqual(id.json, { error: "BK091", message: "Ada menu yang baru saja habis. Muat ulang menu, lalu pesan lagi." });
  const en = await run(soldOut, { ...body, locale: "en" });
  assert.equal(en.status, id.status);
  assert.deepEqual(en.json, { error: "BK091", message: "An item has just run out. Reload the menu, then order again." });
  // Tanpa locale di body: header permintaan (cookie) yang dipakai.
  const limited = deps({ allowed: async () => false }).value;
  const res = await handlePlaceOrder(QR, body, "ip", limited, new Headers({ cookie: "NEXT_LOCALE=en" }));
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: "RATE_LIMITED", message: "Too many orders from this network. Wait a few minutes." });
});
