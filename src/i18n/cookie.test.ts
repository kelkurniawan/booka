import assert from "node:assert/strict";
import { test } from "node:test";

import { localeCookie } from "./cookie";

test("cookie bahasa: atribut persis, Secure hanya di https", () => {
  assert.equal(localeCookie("en", false), "NEXT_LOCALE=en; Path=/; Max-Age=31536000; SameSite=Lax");
  assert.equal(localeCookie("id", true), "NEXT_LOCALE=id; Path=/; Max-Age=31536000; SameSite=Lax; Secure");
  // Tanpa Domain: cookie milik host yang sedang dibuka, termasuk domain sendiri merchant.
  assert.doesNotMatch(localeCookie("en", true), /Domain=/i);
});
