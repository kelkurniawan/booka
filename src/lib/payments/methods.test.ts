import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PAYMENT_METHODS,
  PROVIDER_METHODS,
  availableMethods,
  initialMethod,
  isPaymentMethod,
  type MethodLimit,
} from "./methods";

const limit = (provider: "MIDTRANS" | "XENDIT", method: string, min: number, max: number): MethodLimit => ({
  provider, method, min_amount: min, max_amount: max,
});
const limits: MethodLimit[] = [
  limit("XENDIT", "qris", 1500, 10_000_000),
  limit("XENDIT", "va_bca", 10_000, 50_000_000),
  limit("MIDTRANS", "qris", 1500, 10_000_000),
];

describe("katalog", () => {
  it("sama persis dengan SQL", () => {
    assert.deepEqual([...PAYMENT_METHODS], ["qris", "va_bca", "va_bni", "va_bri", "va_mandiri",
      "va_permata", "gopay", "shopeepay", "dana", "ovo", "card", "alfamart", "indomaret"]);
  });
  it("dukungan provider", () => {
    assert.ok(!PROVIDER_METHODS.MIDTRANS.includes("dana"));
    assert.ok(!PROVIDER_METHODS.MIDTRANS.includes("ovo"));
    assert.ok(!PROVIDER_METHODS.XENDIT.includes("gopay"));
    assert.equal(PROVIDER_METHODS.MIDTRANS.length, 11);
    assert.equal(PROVIDER_METHODS.XENDIT.length, 12);
  });
  it("isPaymentMethod", () => {
    assert.ok(isPaymentMethod("qris"));
    assert.ok(!isPaymentMethod("bitcoin"));
    assert.ok(!isPaymentMethod(1));
  });
});

describe("availableMethods", () => {
  const base = { enabled: ["qris", "va_bca"], unavailable: [] as string[], provider: "XENDIT" as const, amount: 50_000, limits };
  it("urutan katalog", () => assert.deepEqual(availableMethods(base), ["qris", "va_bca"]));
  it("di bawah minimum VA", () => assert.deepEqual(availableMethods({ ...base, amount: 5000 }), ["qris"]));
  it("fallback QRIS", () =>
    assert.deepEqual(availableMethods({ ...base, enabled: ["gopay"] }), ["qris"]));
  it("unavailable menyingkirkan", () =>
    assert.deepEqual(availableMethods({ ...base, unavailable: ["va_bca"] }), ["qris"]));
  it("provider null", () => assert.deepEqual(availableMethods({ ...base, provider: null }), []));
  it("tanpa fallback bila nominal di luar batas QRIS", () =>
    assert.deepEqual(availableMethods({ ...base, enabled: ["gopay"], amount: 100 }), []));
});

describe("initialMethod", () => {
  it("default ada", () =>
    assert.equal(initialMethod({ available: ["qris", "va_bca"], defaultMethod: "va_bca" }), "va_bca"));
  it("default tak tersedia, dua metode", () =>
    assert.equal(initialMethod({ available: ["qris", "va_bca"], defaultMethod: "gopay" }), null));
  it("satu metode", () =>
    assert.equal(initialMethod({ available: ["qris"], defaultMethod: null }), "qris"));
});
