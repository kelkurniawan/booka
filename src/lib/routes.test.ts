import test from "node:test";
import assert from "node:assert/strict";
import { ROUTES, sanitizeRedirect } from "@/lib/routes";

const FB = ROUTES.dashboard;

test("sanitizeRedirect: path internal lolos utuh", () => {
  assert.equal(sanitizeRedirect("/dashboard"), "/dashboard");
  assert.equal(sanitizeRedirect("/dashboard/bookings?b=1#x"), "/dashboard/bookings?b=1#x");
  assert.equal(sanitizeRedirect("/onboarding?u=abc"), "/onboarding?u=abc");
});

test("sanitizeRedirect: nilai kosong dan berbahaya jatuh ke fallback", () => {
  const bad = [
    null,
    "",
    "/\t/evil.com",
    "/%09/evil.com",
    "/\n/evil.com",
    "/ /evil.com",
    "//evil.com",
    "/\\evil.com",
    "/%2F%2Fevil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "%2F%2Fevil.com",
  ];
  for (const v of bad) assert.equal(sanitizeRedirect(v), FB, String(v));
  assert.equal(sanitizeRedirect("//evil.com", "/x"), "/x");
});
