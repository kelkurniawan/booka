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
    "/.//evil.com",
    "/..//evil.com",
    "/a/..//evil.com",
    "/%2e//evil.com",
    "/%2e%2e//evil.com",
  ];
  for (const v of bad) assert.equal(sanitizeRedirect(v), FB, String(v));
  assert.equal(sanitizeRedirect("//evil.com", "/x"), "/x");
});

test("sanitizeRedirect: hasil tidak pernah diawali // atau /\\", () => {
  const inputs = ["/dashboard", "/.//e.com", "/..//e.com", "/a/..//e.com", "/%2e//e.com", "/%2e%2e//e.com", "//e.com", "/\\e.com", "/a/./b"];
  for (const v of inputs) assert.doesNotMatch(sanitizeRedirect(v), /^[/\\]{2}/, v);
});
