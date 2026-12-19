import assert from "node:assert/strict";
import { test } from "node:test";

import { isLeakedPassword } from "./leaked-password";

// SHA-1("password") = 5BAA6 1E4C9B93F3F0682250B6CF8331B7EE68FD8
const SUFFIX = "1E4C9B93F3F0682250B6CF8331B7EE68FD8";

function fakeFetch(body: string, status = 200) {
  const urls: string[] = [];
  const fetcher = (async (url: string) => {
    urls.push(url);
    return new Response(body, { status });
  }) as unknown as typeof fetch;
  return { fetcher, urls };
}

test("isLeakedPassword: cocok berarti bocor, dan hanya 5 karakter hash yang dikirim", async () => {
  const { fetcher, urls } = fakeFetch(`0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n${SUFFIX}:52256179\r\n`);
  assert.equal(await isLeakedPassword("password", fetcher), true);
  assert.deepEqual(urls, ["https://api.pwnedpasswords.com/range/5BAA6"]);
});

test("isLeakedPassword: tidak ada di daftar, atau hanya baris pengisi berjumlah 0, berarti aman", async () => {
  assert.equal(await isLeakedPassword("password", fakeFetch("0018A45C4D1DEF81644B54AB7F969B88D65:1").fetcher), false);
  assert.equal(await isLeakedPassword("password", fakeFetch(`${SUFFIX}:0`).fetcher), false);
});

test("isLeakedPassword: layanan galat atau jaringan putus tidak menghalangi pendaftaran", async () => {
  assert.equal(await isLeakedPassword("password", fakeFetch(`${SUFFIX}:9`, 503).fetcher), false);
  const broken = (async () => {
    throw new Error("putus");
  }) as unknown as typeof fetch;
  assert.equal(await isLeakedPassword("password", broken), false);
});
