import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeWhatsapp } from "@/lib/validations/merchant";

import { DEMO_CUSTOMER_PHONE_PREFIX, demoCustomerPhone, isUndeliverableEmail, placeholderSkip } from "./placeholder";
import { demoPreset } from "./presets";
import { DEMO_SECTORS } from "./sectors";

test("nomor pelanggan contoh setiap preset berawalan DEMO_CUSTOMER_PHONE_PREFIX setelah dinormalkan", () => {
  assert.equal(normalizeWhatsapp(demoCustomerPhone(1)), `${DEMO_CUSTOMER_PHONE_PREFIX}0001`);
  for (const sector of DEMO_SECTORS) {
    for (const b of demoPreset(sector).sampleBookings) {
      assert.ok(normalizeWhatsapp(b.customerPhone).startsWith(DEMO_CUSTOMER_PHONE_PREFIX), `${sector} ${b.customerPhone}`);
    }
  }
});

test("placeholderSkip: nomor contoh di akun DEMO dilewati", () => {
  assert.ok(placeholderSkip("DEMO", { whatsapp: "+628120000001" }));
});

test("placeholderSkip: nomor contoh di merchant biasa atau OWNER tetap dikirim; nomor lain di DEMO dikirim", () => {
  assert.equal(placeholderSkip(null, { whatsapp: "+628120000001" }), null);
  assert.equal(placeholderSkip("OWNER", { whatsapp: "+628120000001" }), null);
  assert.equal(placeholderSkip("DEMO", { whatsapp: "+6281234567890" }), null);
  assert.equal(placeholderSkip("DEMO", { email: "pelanggan@contoh.co.id" }), null);
});

test("placeholderSkip dan isUndeliverableEmail: email .invalid selalu dilewati", () => {
  assert.ok(placeholderSkip(null, { email: "demo-salon@demo.marky.invalid" }));
  assert.ok(isUndeliverableEmail("A@B.INVALID "));
  assert.equal(isUndeliverableEmail("a@invalid.com"), false);
  assert.equal(isUndeliverableEmail(null), false);
});
