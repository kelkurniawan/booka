import assert from "node:assert/strict";
import { test } from "node:test";

import type { ReactElement } from "react";

import { DemoRibbon } from "./demo-ribbon";

test("DemoRibbon: hanya dirender untuk akun demo, dengan teks persis dan warna dari token tema", () => {
  assert.equal(DemoRibbon({ isDemo: false }), null);
  const el = DemoRibbon({ isDemo: true }) as ReactElement<{ role: string; children: string; style: Record<string, string> }>;
  assert.equal(el.props.role, "note");
  assert.equal(el.props.children, "Akun demo Marky. Pesanan di sini tidak diproses sungguhan.");
  assert.deepEqual(Object.values(el.props.style), ["var(--primary)", "var(--primary-foreground)"]);
});
