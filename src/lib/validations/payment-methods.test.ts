import assert from "node:assert/strict";
import { test } from "node:test";

import { paymentMethodsSchema } from "./payment-methods";

const ok = (v: unknown) => paymentMethodsSchema.safeParse(v).success;

test("valid", () => {
  assert.ok(ok({ methods: ["qris"], defaultMethod: null }));
  assert.ok(ok({ methods: ["qris", "gopay"], defaultMethod: "gopay" }));
});
test("kosong ditolak", () => assert.ok(!ok({ methods: [], defaultMethod: null })));
test("duplikat ditolak", () => assert.ok(!ok({ methods: ["qris", "qris"], defaultMethod: null })));
test("metode asing ditolak", () => assert.ok(!ok({ methods: ["bitcoin"], defaultMethod: null })));
test("default di luar daftar ditolak", () => {
  const r = paymentMethodsSchema.safeParse({ methods: ["qris"], defaultMethod: "gopay" });
  assert.ok(!r.success);
  assert.match(r.error.issues[0].message, /metode utama/);
});

test("reenabled harus bagian dari methods", () => {
  assert.ok(ok({ methods: ["qris", "gopay"], defaultMethod: null, reenabled: ["gopay"] }));
  assert.ok(!ok({ methods: ["qris"], defaultMethod: null, reenabled: ["gopay"] }));
  assert.ok(!ok({ methods: ["qris"], defaultMethod: null, reenabled: ["bitcoin"] }));
});
