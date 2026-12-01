import assert from "node:assert/strict";
import { test } from "node:test";

import { leaveDemo } from "./leave";

test("leaveDemo: signOut sekali lalu redirect ke /masuk?next=/dashboard", async () => {
  const calls: string[] = [];
  await assert.rejects(
    leaveDemo({
      signOut: async () => void calls.push("signOut"),
      redirect: (to) => {
        calls.push(`redirect:${to}`);
        throw new Error("NEXT_REDIRECT");
      },
    }),
    /NEXT_REDIRECT/,
  );
  assert.deepEqual(calls, ["signOut", "redirect:/masuk?next=/dashboard"]);
});
