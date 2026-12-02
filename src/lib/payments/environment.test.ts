import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assertChargeAllowed,
  isSandboxBlocked,
  isSandboxCredential,
  paymentsLiveOnly,
  SANDBOX_BLOCKED_MESSAGE,
  SandboxBlockedError,
  validateKeyEnvironment,
} from "./environment";

test("isSandboxCredential: tiap prefiks sandbox dikenali, kunci produksi tidak", () => {
  assert.equal(isSandboxCredential("MIDTRANS", "SB-Mid-server-abc"), true);
  assert.equal(isSandboxCredential("MIDTRANS", "SB-Mid-client-abc"), true);
  assert.equal(isSandboxCredential("XENDIT", "xnd_development_abc"), true);
  assert.equal(isSandboxCredential("MIDTRANS", "Mid-server-abc"), false);
  assert.equal(isSandboxCredential("XENDIT", "xnd_production_abc"), false);
  // Prefiks provider lain tidak berlaku.
  assert.equal(isSandboxCredential("XENDIT", "SB-Mid-server-abc"), false);
});

test("paymentsLiveOnly: hanya produksi Vercel tanpa ALLOW_SANDBOX_PAYMENTS", () => {
  assert.equal(paymentsLiveOnly({ VERCEL_ENV: "production" }), true);
  assert.equal(paymentsLiveOnly({ VERCEL_ENV: "production", ALLOW_SANDBOX_PAYMENTS: "true" }), false);
  assert.equal(paymentsLiveOnly({ VERCEL_ENV: "production", ALLOW_SANDBOX_PAYMENTS: "false" }), true);
  assert.equal(paymentsLiveOnly({ VERCEL_ENV: "preview" }), false);
  assert.equal(paymentsLiveOnly({}), false);
});

test("paymentsLiveOnly: merchant demo boleh sandbox di produksi, merchant biasa tidak", () => {
  assert.equal(paymentsLiveOnly({ VERCEL_ENV: "production" }, true), false);
  assert.equal(paymentsLiveOnly({ VERCEL_ENV: "production" }, false), true);
  assert.equal(paymentsLiveOnly({ VERCEL_ENV: "production" }), true);
  assert.equal(paymentsLiveOnly({ VERCEL_ENV: "production", ALLOW_SANDBOX_PAYMENTS: "true" }, false), false);
  assert.equal(paymentsLiveOnly({ VERCEL_ENV: "preview" }, false), false);
});

test("validateKeyEnvironment: live menolak sandbox (BK108), luar produksi boleh", () => {
  assert.equal(validateKeyEnvironment("MIDTRANS", "SB-Mid-server-abc", "SANDBOX", true), SANDBOX_BLOCKED_MESSAGE);
  assert.equal(validateKeyEnvironment("MIDTRANS", "SB-Mid-server-abc", "PRODUCTION", true), SANDBOX_BLOCKED_MESSAGE);
  assert.equal(validateKeyEnvironment("MIDTRANS", "Mid-server-abc", "SANDBOX", true), SANDBOX_BLOCKED_MESSAGE);
  assert.equal(validateKeyEnvironment("MIDTRANS", "Mid-server-abcdef", "PRODUCTION", true), null);
  assert.equal(validateKeyEnvironment("MIDTRANS", "SB-Mid-server-abc", "SANDBOX", false), null);
});

test("validateKeyEnvironment: kunci sandbox dideklarasikan PRODUCTION ditolak di luar live", () => {
  assert.match(validateKeyEnvironment("XENDIT", "xnd_development_abc", "PRODUCTION", false) ?? "", /kunci uji/);
  assert.equal(validateKeyEnvironment("XENDIT", "xnd_production_abc", "PRODUCTION", false), null);
});

test("assertChargeAllowed: koneksi SANDBOX atau kunci berprefiks sandbox diblok saat live", () => {
  assert.throws(() => assertChargeAllowed("MIDTRANS", { environment: "SANDBOX", credential: "x" }, true), SandboxBlockedError);
  assert.throws(
    () => assertChargeAllowed("MIDTRANS", { environment: "PRODUCTION", credential: "SB-Mid-server-x" }, true),
    SandboxBlockedError,
  );
  assert.doesNotThrow(() => assertChargeAllowed("MIDTRANS", { environment: "PRODUCTION", credential: "Mid-server-x" }, true));
  assert.doesNotThrow(() => assertChargeAllowed("MIDTRANS", { environment: "SANDBOX", credential: "SB-Mid-server-x" }, false));
  assert.equal(isSandboxBlocked("SANDBOX", false), false);
});
