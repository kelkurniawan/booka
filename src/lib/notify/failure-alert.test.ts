import assert from "node:assert/strict";
import { test } from "node:test";

import { reportSendFailure } from "./failure-alert";

type Call = { message: string; context: { level: "warning"; tags: Record<string, string> } };

function recorder() {
  const calls: Call[] = [];
  return { calls, capture: (message: string, context: Call["context"]) => void calls.push({ message, context }) };
}

test("gagal WAHA dilaporkan dengan tag channel, kind, provider", () => {
  const { calls, capture } = recorder();
  reportSendFailure({ channel: "WHATSAPP", kind: "BOOKING_PAID_CUSTOMER", reason: "waha HTTP 401" }, capture);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].message, "[notify] gagal mengirim");
  assert.equal(calls[0].context.level, "warning");
  assert.deepEqual(calls[0].context.tags, {
    channel: "WHATSAPP",
    kind: "BOOKING_PAID_CUSTOMER",
    provider: "waha",
    reason: "waha HTTP 401",
  });
});

test("kuota Resend habis (429) dilaporkan", () => {
  const { calls, capture } = recorder();
  reportSendFailure({ channel: "EMAIL", kind: "BOOKING_PAID_CUSTOMER", reason: "resend HTTP 429" }, capture);
  assert.equal(calls[0].context.tags.provider, "resend");
});

test("reason panjang dipotong 200 karakter", () => {
  const { calls, capture } = recorder();
  reportSendFailure({ channel: "EMAIL", kind: "BOOKING_PAID_CUSTOMER", reason: "x".repeat(500) }, capture);
  assert.equal(calls[0].context.tags.reason.length, 200);
});

test("push gagal tidak dilaporkan: langganan mati (410) itu keadaan HP pelanggan", () => {
  const { calls, capture } = recorder();
  reportSendFailure({ channel: "PUSH", kind: "REMINDER_CUSTOMER", reason: "push: HTTP 410" }, capture);
  assert.equal(calls.length, 0);
});

test("nomor dan email di reason penyedia disamarkan, kode HTTP tetap", () => {
  const { calls, capture } = recorder();
  reportSendFailure(
    { channel: "WHATSAPP", kind: "BOOKING_PAID_CUSTOMER", reason: "fonnte: invalid target 6281234567890 / a.b@x.id HTTP 400" },
    capture,
  );
  assert.equal(calls[0].context.tags.reason, "fonnte: invalid target [angka] / [email] HTTP 400");
  assert.equal(calls[0].context.tags.provider, "fonnte");
});

test("nomor berspasi disamarkan dan provider diambil dari teks tersamar", () => {
  const { calls, capture } = recorder();
  reportSendFailure(
    { channel: "WHATSAPP", kind: "BOOKING_PAID_CUSTOMER", reason: "+62 812-3456-7890 tidak terdaftar" },
    capture,
  );
  assert.equal(calls[0].context.tags.reason, "+[angka] tidak terdaftar");
  assert.equal(calls[0].context.tags.provider, "unknown");
});
