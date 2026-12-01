import assert from "node:assert/strict";
import { before, test } from "node:test";

import type { ChargeParams } from "./types";

let midtransChargeBody: typeof import("./midtrans-methods").midtransChargeBody;
let midtransDisplay: typeof import("./midtrans-methods").midtransDisplay;
let ChargeRejectedError: typeof import("./errors").ChargeRejectedError;

before(async () => {
  ({ midtransChargeBody, midtransDisplay } = await import("./midtrans-methods"));
  ({ ChargeRejectedError } = await import("./errors"));
});

const NOW = Date.parse("2026-12-02T03:00:00Z");
const params = (method: ChargeParams["method"], extra: Partial<ChargeParams> = {}): ChargeParams => ({
  reference: "bkp_abc_1",
  method,
  amount: 44000,
  environment: "SANDBOX",
  credential: "k",
  expiresAt: new Date(NOW + 90_000).toISOString(),
  returnUrl: "https://marky.id/pesanan/t",
  customerName: "Budi",
  customerPhone: "0812",
  description: "Potong rambut",
  ...extra,
});
type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const bodyOf = (m: ChargeParams["method"], e: Partial<ChargeParams> = {}) => midtransChargeBody(params(m, e), NOW) as Body;

test("body VA bank_transfer per bank + custom_expiry", () => {
  for (const [m, bank] of [["va_bca", "bca"], ["va_bni", "bni"], ["va_bri", "bri"]] as const) {
    const b = bodyOf(m);
    assert.equal(b.payment_type, "bank_transfer");
    assert.equal(b.bank_transfer.bank, bank);
    assert.equal(b.transaction_details.order_id, "bkp_abc_1");
    assert.equal(b.custom_expiry.expiry_duration, 90);
    assert.equal(b.custom_expiry.order_time, "2026-12-02 10:00:00 +0700");
  }
});

test("body permata, echannel (batas 30 karakter), gopay, shopeepay", () => {
  assert.equal(bodyOf("va_permata").payment_type, "permata");
  const e = bodyOf("va_mandiri", { description: "x".repeat(50) });
  assert.equal(e.payment_type, "echannel");
  assert.equal(e.echannel.bill_info2.length, 30);
  assert.ok(e.echannel.bill_info1.length <= 10);
  const g = bodyOf("gopay");
  assert.equal(g.payment_type, "gopay");
  assert.equal(g.gopay.callback_url, "https://marky.id/pesanan/t");
  assert.equal(bodyOf("shopeepay").shopeepay.callback_url, "https://marky.id/pesanan/t");
});

test("body Snap: satu enabled_payments, menit dibulatkan ke bawah, minimal 1", () => {
  const cases = [["card", "credit_card"], ["alfamart", "alfamart"], ["indomaret", "indomaret"]] as const;
  for (const [m, ep] of cases) {
    const b = bodyOf(m);
    assert.deepEqual(b.enabled_payments, [ep]);
    assert.equal(b.payment_type, undefined);
    assert.equal(b.expiry.duration, 1); // 90 dtk -> 1
    assert.equal(b.page_expiry.duration, 1);
    assert.equal(b.callbacks.finish, "https://marky.id/pesanan/t");
  }
  assert.equal(bodyOf("card", { expiresAt: new Date(NOW + 10 * 60_000 + 59_000).toISOString() }).expiry.duration, 10);
});

test("body: qris tidak dibentuk di sini", () => {
  assert.throws(() => midtransChargeBody(params("qris"), NOW));
});

// Contoh jawaban dari docs.midtrans.com (bank transfer, echannel, permata, gopay, shopeepay).
test("display VA BCA/BNI/BRI dari va_numbers[0]", () => {
  const body = { status_code: "201", va_numbers: [{ bank: "bca", va_number: "812785002530231" }] };
  assert.deepEqual(midtransDisplay("va_bca", body), { kind: "va", bank: "bca", number: "812785002530231" });
});

test("display Permata dan Mandiri", () => {
  assert.deepEqual(midtransDisplay("va_permata", { permata_va_number: "850003072869607" }), {
    kind: "va", bank: "permata", number: "850003072869607",
  });
  assert.deepEqual(midtransDisplay("va_mandiri", { bill_key: "778347787706", biller_code: "70012" }), {
    kind: "va", bank: "mandiri", number: "778347787706", billerCode: "70012",
  });
});

test("display GoPay dan ShopeePay dari actions", () => {
  const actions = [
    { name: "generate-qr-code", method: "GET", url: "https://api.sandbox.veritrans.co.id/v2/gopay/x/qr-code" },
    { name: "deeplink-redirect", method: "GET", url: "https://simulator.sandbox.midtrans.com/gopay/ui/checkout?referenceid=Y" },
    { name: "get-status", method: "GET", url: "https://s" },
  ];
  assert.deepEqual(midtransDisplay("gopay", { actions }), {
    kind: "wallet",
    deeplink: "https://simulator.sandbox.midtrans.com/gopay/ui/checkout?referenceid=Y",
    qrString: "https://api.sandbox.veritrans.co.id/v2/gopay/x/qr-code",
  });
  assert.deepEqual(midtransDisplay("shopeepay", { actions: [actions[1]] }), {
    kind: "wallet", deeplink: actions[1].url, qrString: null,
  });
});

test("display Snap dan qris", () => {
  assert.deepEqual(midtransDisplay("card", { token: "t", redirect_url: "https://app.sandbox.midtrans.com/snap/v4/redirection/t" }), {
    kind: "redirect", url: "https://app.sandbox.midtrans.com/snap/v4/redirection/t",
  });
  assert.deepEqual(midtransDisplay("qris", { qr_string: "0002" }), { kind: "qr", qrString: "0002" });
});

test("jawaban tanpa bidang wajib -> ChargeRejectedError", () => {
  const cases: [ChargeParams["method"], Record<string, unknown>][] = [
    ["va_bca", { va_numbers: [] }],
    ["va_bni", {}],
    ["va_permata", {}],
    ["va_mandiri", { bill_key: "1" }],
    ["gopay", { actions: [] }],
    ["shopeepay", { actions: [{ name: "get-status", url: "u" }] }],
    ["card", {}],
    ["qris", {}],
  ];
  for (const [m, body] of cases) {
    assert.throws(() => midtransDisplay(m, body), (e) => e instanceof ChargeRejectedError, m);
  }
});
