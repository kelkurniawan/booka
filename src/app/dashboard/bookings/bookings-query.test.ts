import assert from "node:assert/strict";
import { test } from "node:test";

import { createClient } from "@supabase/supabase-js";

import { applyBookingFilters, bookingsSource } from "./bookings-query";

/** Klien supabase-js sungguhan, `fetch` palsu: yang diuji URL PostgREST yang benar-benar terbentuk. */
async function requestUrl(opts: { searchTerm: string; bayar: Parameters<typeof applyBookingFilters>[1]["bayar"] }) {
  let captured = "";
  const client = createClient("http://localhost:54321", "anon-key", {
    global: {
      fetch: async (input) => {
        captured = String(input instanceof Request ? input.url : input);
        return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
      },
    },
  });
  const base = client.from("bookings").select("id").eq("merchant_id", "m-1");
  await applyBookingFilters(base, opts);
  return new URL(captured).searchParams;
}

test("cari kode: rentang id, tanpa ilike, merchant tetap terfilter", async () => {
  const p = await requestUrl({ searchTerm: "bk 7f3a21", bayar: null });
  assert.equal(p.get("merchant_id"), "eq.m-1");
  assert.deepEqual(p.getAll("id"), [
    "gte.7f3a2100-0000-0000-0000-000000000000",
    "lte.7f3a21ff-ffff-ffff-ffff-ffffffffffff",
  ]);
  assert.equal(p.get("or"), null);
});

test("cari nama: ilike nama atau WhatsApp", async () => {
  const p = await requestUrl({ searchTerm: "ayu", bayar: null });
  assert.equal(p.get("or"), "(customer_name.ilike.%ayu%,customer_whatsapp.ilike.%ayu%)");
  assert.equal(p.get("id"), null);
  assert.equal(p.get("merchant_id"), "eq.m-1");
});

test("BK-7F3A21: hanya rentang id, tanpa ilike", async () => {
  const p = await requestUrl({ searchTerm: "BK-7F3A21", bayar: null });
  assert.equal(p.getAll("id").length, 2);
  assert.equal(p.get("or"), null);
});

test("081234 tanpa BK: id ATAU nama ATAU WhatsApp dalam satu or", async () => {
  const p = await requestUrl({ searchTerm: "081234", bayar: null });
  assert.equal(
    p.get("or"),
    "(and(id.gte.08123400-0000-0000-0000-000000000000,id.lte.081234ff-ffff-ffff-ffff-ffffffffffff),customer_name.ilike.%081234%,customer_whatsapp.ilike.%081234%)",
  );
  assert.equal(p.get("id"), null);
  assert.equal(p.get("merchant_id"), "eq.m-1");
});

test("kode BK dan filter DP: id range plus or kelompok DP", async () => {
  const p = await requestUrl({ searchTerm: "BK7F3A21", bayar: "DP" });
  assert.equal(p.get("or"), "(and(status.eq.PAID,amount_due_on_site.gt.0,paid_on_site_at.is.null))");
  assert.equal(p.getAll("id").length, 2);
  assert.equal(p.get("merchant_id"), "eq.m-1");
});

test("nama dan filter bayar: dua or terpisah", async () => {
  const p = await requestUrl({ searchTerm: "ayu", bayar: "BELUM_BAYAR" });
  assert.equal(p.getAll("or").length, 2);
  assert.equal(p.getAll("or")[1], "(and(status.eq.CONFIRMED,amount_due_on_site.gt.0,paid_on_site_at.is.null),status.eq.PENDING)");
});

test("tanpa pencarian dan filter: hanya merchant_id", async () => {
  const p = await requestUrl({ searchTerm: "", bayar: null });
  assert.equal(p.get("or"), null);
  assert.equal(p.get("id"), null);
  assert.equal(p.get("merchant_id"), "eq.m-1");
});

/** URL PostgREST yang dibentuk bookingsSource (plus filter lanjutan), dengan `fetch` palsu. */
async function sourceUrl(opts: Omit<Parameters<typeof bookingsSource>[1], "merchantId">) {
  let captured = "";
  let method = "";
  let body = "";
  const client = createClient("http://localhost:54321", "anon-key", {
    global: {
      fetch: async (input, init) => {
        captured = String(input instanceof Request ? input.url : input);
        method = init?.method ?? "GET";
        body = typeof init?.body === "string" ? init.body : "";
        return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
      },
    },
  });
  await bookingsSource(client, { ...opts, merchantId: "m-1" });
  const url = new URL(captured);
  return { path: url.pathname, p: url.searchParams, method, body };
}

const NOW_ISO = "2026-12-01T05:00:00.000Z";

test("SISA: langsung dari tabel, persis definisi owed di analytics_owed, merchant terfilter", async () => {
  const { path, p } = await sourceUrl({ tab: "UPCOMING", owed: true, nowISO: NOW_ISO });
  assert.equal(path, "/rest/v1/bookings");
  assert.equal(p.get("merchant_id"), "eq.m-1");
  assert.equal(p.get("status"), "in.(PAID,CONFIRMED)");
  assert.equal(p.get("amount_due_on_site"), "gt.0");
  assert.equal(p.get("paid_on_site_at"), "is.null");
  assert.equal(p.get("no_show_at"), "is.null");
  assert.equal(p.get("start_datetime"), `lt.${NOW_ISO}`);
  assert.equal(p.get("p_tab"), null);
});

test("SISA mengabaikan tab: URL sama untuk tab mana pun", async () => {
  const a = await sourceUrl({ tab: "ACTION", owed: true, nowISO: NOW_ISO });
  const b = await sourceUrl({ tab: "HISTORY", owed: true, nowISO: NOW_ISO });
  assert.equal(a.p.toString(), b.p.toString());
});

test("tanpa SISA: lewat RPC bookings_in_tab per tab, merchant terfilter, tanpa saringan owed", async () => {
  const { path, p, body } = await sourceUrl({ tab: "HISTORY", owed: false, nowISO: NOW_ISO });
  assert.equal(path, "/rest/v1/rpc/bookings_in_tab");
  assert.deepEqual(JSON.parse(body), { p_tab: "HISTORY" });
  assert.equal(p.get("merchant_id"), "eq.m-1");
  assert.equal(p.get("start_datetime"), null);
});

test("head: hitungan memakai HEAD", async () => {
  assert.equal((await sourceUrl({ tab: "ACTION", owed: true, nowISO: NOW_ISO, head: true })).method, "HEAD");
  assert.equal((await sourceUrl({ tab: "ACTION", owed: false, nowISO: NOW_ISO, head: true })).method, "HEAD");
});
