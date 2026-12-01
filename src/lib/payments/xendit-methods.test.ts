import assert from "node:assert/strict";
import { before, test } from "node:test";

import type { ChargeParams } from "./types";

let xenditChargeRequest: typeof import("./xendit-methods").xenditChargeRequest;
let xenditDisplay: typeof import("./xendit-methods").xenditDisplay;
let xenditTransactionId: typeof import("./xendit-methods").xenditTransactionId;
let normalizePhone: typeof import("./xendit-methods").normalizeIdPhone;
let ChargeRejectedError: typeof import("./errors").ChargeRejectedError;

before(async () => {
  ({ xenditChargeRequest, xenditDisplay, xenditTransactionId, normalizeIdPhone: normalizePhone } = await import("./xendit-methods"));
  ({ ChargeRejectedError } = await import("./errors"));
});

const NOW = Date.parse("2026-12-02T03:00:00Z");
const params = (method: ChargeParams["method"], extra: Partial<ChargeParams> = {}): ChargeParams => ({
  reference: "bkp_abc_1",
  method,
  amount: 44000,
  environment: "SANDBOX",
  credential: "k",
  expiresAt: "2026-12-02T03:01:30.900Z",
  returnUrl: "https://marky.id/pesanan/t",
  customerName: "Budi",
  customerPhone: "0812345678",
  description: "Potong rambut",
  ...extra,
});
type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const req = (m: ChargeParams["method"], e: Partial<ChargeParams> = {}) => xenditChargeRequest(params(m, e), NOW);

test("VA: Payment Requests v3, kode kanal, kedaluwarsa dibulatkan ke bawah", () => {
  for (const [m, code] of [
    ["va_bca", "BCA_VIRTUAL_ACCOUNT"], ["va_bni", "BNI_VIRTUAL_ACCOUNT"], ["va_bri", "BRI_VIRTUAL_ACCOUNT"],
    ["va_mandiri", "MANDIRI_VIRTUAL_ACCOUNT"], ["va_permata", "PERMATA_VIRTUAL_ACCOUNT"],
  ] as const) {
    const r = req(m);
    assert.equal(r.path, "/v3/payment_requests");
    assert.equal(r.headers["api-version"], "2024-11-11");
    const b = r.body as Body;
    assert.deepEqual(
      { ...b, channel_properties: undefined },
      { reference_id: "bkp_abc_1", type: "PAY", country: "ID", currency: "IDR", request_amount: 44000, channel_code: code, description: "Potong rambut", channel_properties: undefined },
    );
    assert.equal(b.channel_properties.expires_at, "2026-12-02T03:01:30Z");
    assert.equal(b.channel_properties.display_name, "Budi");
  }
});

test("e-wallet: tautan kembali; OVO memakai nomor +62", () => {
  for (const [m, code] of [["shopeepay", "SHOPEEPAY"], ["dana", "DANA"]] as const) {
    const b = req(m).body as Body;
    assert.equal(b.channel_code, code);
    assert.deepEqual(b.channel_properties, { success_return_url: "https://marky.id/pesanan/t", failure_return_url: "https://marky.id/pesanan/t" });
  }
  const o = req("ovo").body as Body;
  assert.equal(o.channel_code, "OVO");
  assert.equal(o.channel_properties.mobile_number, "+62812345678");
});

test("normalisasi nomor", () => {
  assert.equal(normalizePhone("0812-3456 78"), "+62812345678");
  assert.equal(normalizePhone("+62812345678"), "+62812345678");
  assert.equal(normalizePhone("62812345678"), "+62812345678");
  assert.equal(normalizePhone("812345678"), "+62812345678");
});

test("kartu, Alfamart, Indomaret lewat Invoice dengan satu payment_methods", () => {
  for (const [m, pm] of [["card", "CREDIT_CARD"], ["alfamart", "ALFAMART"], ["indomaret", "INDOMARET"]] as const) {
    const r = req(m);
    assert.equal(r.path, "/v2/invoices");
    const b = r.body as Body;
    assert.deepEqual(b.payment_methods, [pm]);
    assert.equal(b.external_id, "bkp_abc_1");
    assert.equal(b.amount, 44000);
    assert.equal(b.currency, "IDR");
    assert.equal(b.invoice_duration, 90);
    assert.equal(b.success_redirect_url, "https://marky.id/pesanan/t");
  }
});

test("qris tidak dibentuk di sini", () => {
  assert.throws(() => req("qris"));
});

test("display VA", () => {
  const body = { payment_request_id: "pr-1", actions: [{ type: "PRESENT_TO_CUSTOMER", descriptor: "VIRTUAL_ACCOUNT_NUMBER", value: "8881" }] };
  assert.deepEqual(xenditDisplay("va_bca", body), { kind: "va", bank: "bca", number: "8881" });
  assert.deepEqual(xenditDisplay("va_mandiri", body), { kind: "va", bank: "mandiri", number: "8881" });
  assert.equal(xenditTransactionId("va_bca", body), "pr-1");
  assert.throws(() => xenditDisplay("va_bca", { actions: [] }), ChargeRejectedError);
});

test("display e-wallet", () => {
  const dana = { actions: [{ type: "REDIRECT_CUSTOMER", descriptor: "WEB_URL", value: "https://w" }, { type: "REDIRECT_CUSTOMER", descriptor: "DEEPLINK_URL", value: "dana://x" }] };
  assert.deepEqual(xenditDisplay("dana", dana), { kind: "wallet", deeplink: "dana://x", qrString: null });
  const web = { actions: [{ type: "REDIRECT_CUSTOMER", descriptor: "WEB_URL", value: "https://w" }] };
  assert.deepEqual(xenditDisplay("shopeepay", web), { kind: "wallet", deeplink: "https://w", qrString: null });
  assert.throws(() => xenditDisplay("shopeepay", { actions: [] }), ChargeRejectedError);
  assert.deepEqual(
    xenditDisplay("ovo", { channel_properties: { mobile_number: "+62812345678" }, actions: [] }),
    { kind: "wallet", deeplink: null, qrString: null, pushedTo: "+62812****78" },
  );
});

test("display redirect dan transactionId invoice/qris", () => {
  assert.deepEqual(xenditDisplay("card", { id: "inv1", invoice_url: "https://checkout" }), { kind: "redirect", url: "https://checkout" });
  assert.throws(() => xenditDisplay("alfamart", {}), ChargeRejectedError);
  assert.equal(xenditTransactionId("indomaret", { id: "inv1" }), "inv1");
  assert.equal(xenditTransactionId("qris", { id: "qr_1" }), "qr_1");
});
