import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { CheckoutError, submitCheckout, type CheckoutSubmitPayload } from "./checkout";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const payload: CheckoutSubmitPayload = {
  username: "salon-ayu",
  serviceId: "11111111-1111-4111-8111-111111111111",
  staffId: null,
  startUtc: "2026-12-05T03:00:00.000Z",
  customer_name: "Budi",
  customer_whatsapp: "+6281234567890",
  voucherCode: null,
  partySize: null,
  areaId: null,
  tableId: null,
  courtId: null,
  durationMinutes: null,
  customerNote: null,
  locale: "en",
};

function stubFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return calls;
}

test("submitCheckout: body POST /api/bookings memuat locale halaman dan kunci idempoten", async () => {
  const calls = stubFetch(200, { bookingId: "b1", bookingUrl: "/pesanan/x" });
  const result = await submitCheckout(payload, "key-1", "fallback");
  assert.equal(result.bookingId, "b1");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/bookings");
  const sent = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
  assert.equal(sent.locale, "en");
  assert.equal((calls[0].init.headers as Record<string, string>)["Idempotency-Key"], "key-1");
});

test("submitCheckout: locale id juga dikirim apa adanya", async () => {
  const calls = stubFetch(200, { bookingId: "b2" });
  await submitCheckout({ ...payload, locale: "id" }, "key-2", "fallback");
  assert.equal(JSON.parse(String(calls[0].init.body)).locale, "id");
});

test("submitCheckout: galat tanpa pesan server memakai pesan cadangan dan answered=false", async () => {
  stubFetch(500, null);
  await assert.rejects(submitCheckout(payload, "key-3", "Gagal membuat booking, silakan coba lagi."), (error) => {
    assert.ok(error instanceof CheckoutError);
    assert.equal(error.message, "Gagal membuat booking, silakan coba lagi.");
    assert.equal(error.answered, false);
    return true;
  });
});

test("submitCheckout: galat berpesan dari server diteruskan dengan kodenya", async () => {
  stubFetch(409, { error: "Slot sudah diambil.", code: "BK001" });
  await assert.rejects(submitCheckout(payload, "key-4", "fallback"), (error) => {
    assert.ok(error instanceof CheckoutError);
    assert.equal(error.message, "Slot sudah diambil.");
    assert.equal(error.code, "BK001");
    assert.equal(error.answered, true);
    return true;
  });
});
