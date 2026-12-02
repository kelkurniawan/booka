import assert from "node:assert/strict";
import { test } from "node:test";

import enBooking from "../../../messages/en/booking.json";
import idBooking from "../../../messages/id/booking.json";

// Struktur pita (role, token tema, null untuk non-demo) diuji lewat render di preview-intl.test.ts:
// modul yang memakai next-intl tidak bisa diimpor di bawah --conditions=react-server.
test("DemoRibbon: teks id sama persis dengan teks lama, en tersedia", () => {
  assert.equal(idBooking.demoRibbon, "Akun demo Marky. Pesanan di sini tidak diproses sungguhan.");
  assert.equal(enBooking.demoRibbon, "Marky demo account. Bookings here are not actually processed.");
});
