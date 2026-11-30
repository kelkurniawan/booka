import assert from "node:assert/strict";
import { test } from "node:test";

import { scrubEvent, scrubText } from "./scrub";

test("token di path /pesanan/ disensor, query dan sisa path tetap", () => {
  assert.equal(
    scrubText("https://marky.id/pesanan/Ab_c-123XYZ?x=1"),
    "https://marky.id/pesanan/[token]?x=1",
  );
});

test("nomor WhatsApp dan email di pesan error disensor", () => {
  assert.equal(
    scrubText("gagal kirim ke +6281234567890 / rina@contoh.id"),
    "gagal kirim ke [nomor] / [email]",
  );
});

test("scrubEvent membersihkan url, transaksi, breadcrumb, dan membuang data request", () => {
  const event = scrubEvent({
    request: {
      url: "https://marky.id/pesanan/rahasia",
      headers: { cookie: "sb=..." },
      data: { customer_whatsapp: "+6281234567890" },
    },
    transaction: "GET /pesanan/rahasia",
    breadcrumbs: [{ message: "navigasi", data: { to: "/pesanan/rahasia" } }],
    user: { ip_address: "1.2.3.4" },
  });
  assert.equal(event.request?.url, "https://marky.id/pesanan/[token]");
  assert.equal(event.request?.headers, undefined);
  assert.equal(event.request?.data, undefined);
  assert.equal(event.transaction, "GET /pesanan/[token]");
  assert.equal(event.breadcrumbs?.[0].data?.to, "/pesanan/[token]");
  assert.equal(event.user, undefined);
});

test("token pesanan meja dan QR disensor", () => {
  const qr = "a".repeat(32);
  const token = "b".repeat(48);
  assert.equal(scrubText(`GET /meja/${qr}`), "GET /meja/[token]");
  assert.equal(scrubText(`/meja/status/${token}/invoice`), "/meja/status/[token]/invoice");
  assert.equal(scrubText(`/api/meja/${qr}/pesan`), "/api/meja/[token]/pesan");
  assert.equal(scrubText(`/api/meja/status/${token}`), "/api/meja/status/[token]");
});
