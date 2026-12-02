import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isoDayOfWeek, jakartaDateISO } from "@/lib/booking/slots";
import type { Database } from "@/types/database";

import { demoPreset } from "./presets";
import { DEMO_SECTORS, type DemoSector } from "./sectors";
import { seedDemoMerchant, type SeedDeps } from "./seed";

const DEMO = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-02T03:00:00Z"); // Rabu 10.00 WIB

type Write = { table: string; op: string; values: unknown; filters: [string, unknown][] };

/**
 * Klien palsu yang mencatat setiap tulis (insert/upsert/update/delete) beserta
 * filternya, dan urutan panggilan. fake-supabase.ts belum mengenal insert/upsert.
 */
function recorder(opts: { ownerConnections?: unknown[]; ownerActive?: string | null; fail?: string } = {}) {
  const log: string[] = [];
  const writes: Write[] = [];
  const rpcs: { name: string; args: Record<string, unknown> }[] = [];
  const client = {
    from(table: string) {
      let op = "select";
      let values: unknown = null;
      const filters: [string, unknown][] = [];
      const chain: Record<string, unknown> = {};
      const result = () => {
        if (op === "select") {
          const data =
            table === "payment_connections" ? opts.ownerConnections ?? [] :
            table === "merchants" ? [{ active_payment_provider: opts.ownerActive ?? null }] : [];
          return { data, error: null };
        }
        writes.push({ table, op, values, filters });
        log.push(`${op}:${table}`);
        return { data: null, error: opts.fail === `${op}:${table}` ? { message: "gagal palsu" } : null };
      };
      for (const m of ["select", "order", "in", "limit"]) chain[m] = () => chain;
      chain.not = (col: string, o: string, v: unknown) => (filters.push([`not.${col}.${o}`, v]), chain);
      chain.eq = (col: string, v: unknown) => (filters.push([col, v]), chain);
      chain.is = (col: string, v: unknown) => (filters.push([col, v]), chain);
      for (const m of ["insert", "upsert", "update"]) chain[m] = (v: unknown) => ((op = m), (values = v), chain);
      chain.delete = () => ((op = "delete"), chain);
      chain.maybeSingle = () => {
        const r = result();
        return Promise.resolve({ ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data });
      };
      chain.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad);
      return chain;
    },
    rpc(name: string, args: Record<string, unknown>) {
      rpcs.push({ name, args });
      log.push(`rpc:${name}`);
      const error = opts.fail === `rpc:${name}` ? { message: "gagal palsu", code: "BK116" } : null;
      return Promise.resolve({ data: null, error });
    },
  };
  return { admin: client as unknown as SupabaseClient<Database>, log, writes, rpcs };
}

function credDeps() {
  const loaded: [string, string][] = [];
  const stored: Record<string, unknown>[] = [];
  const deps: SeedDeps = {
    now: NOW,
    loadCredential: async (merchantId, provider) => {
      loaded.push([merchantId, provider]);
      return { environment: "SANDBOX", credential: `kunci-${provider}`, webhookToken: provider === "XENDIT" ? "tok" : null };
    },
    storeCredential: async (params) => {
      stored.push(params);
    },
  };
  return { deps, loaded, stored };
}

const rowsOf = (w: Write) => (Array.isArray(w.values) ? w.values : [w.values]) as Record<string, unknown>[];
const bookingsOf = (writes: Write[]) => writes.filter((w) => w.table === "bookings").flatMap(rowsOf);

describe("seedDemoMerchant", () => {
  it("reset dulu dengan id demo, semua tulis membawa id demo dan tidak pernah id pemilik", async () => {
    for (const sector of DEMO_SECTORS) {
      const r = recorder({ ownerConnections: [{ provider: "MIDTRANS", connection_mode: "MANUAL_KEY", provider_account_id: null, scope: null }] });
      await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector }, credDeps().deps);
      assert.equal(r.log[0], "rpc:reset_demo_merchant");
      assert.deepEqual(r.rpcs[0].args, { p_merchant_id: DEMO });
      assert.ok(r.writes.length > 5);
      for (const w of r.writes) {
        assert.ok(!JSON.stringify(w).includes(OWNER), `${sector} ${w.op}:${w.table} memuat id pemilik`);
        if (w.op === "insert" || w.op === "upsert") {
          for (const row of rowsOf(w)) assert.equal(row.merchant_id, DEMO, `${sector} ${w.op}:${w.table}`);
        } else {
          const key = w.table === "merchants" ? "id" : "merchant_id";
          assert.ok(w.filters.some(([c, v]) => c === key && v === DEMO), `${sector} ${w.op}:${w.table} tanpa filter demo`);
        }
      }
      for (const rpc of r.rpcs.slice(1)) assert.equal(rpc.name, "issue_booking_invoice");
    }
  });

  it("menyalin koneksi sandbox pemilik: kredensial disimpan untuk id demo, penyedia aktif ikut pemilik", async () => {
    const r = recorder({
      ownerConnections: [
        { provider: "MIDTRANS", connection_mode: "MANUAL_KEY", provider_account_id: null, scope: null },
        { provider: "XENDIT", connection_mode: "MANUAL_KEY", provider_account_id: null, scope: null },
      ],
      ownerActive: "XENDIT",
    });
    const c = credDeps();
    const out = await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector: "restoran" }, c.deps);
    assert.deepEqual(out, { sandboxCopied: true });
    assert.deepEqual(c.loaded, [[OWNER, "MIDTRANS"], [OWNER, "XENDIT"]]);
    assert.deepEqual(c.stored, [
      { merchantId: DEMO, provider: "MIDTRANS", accessToken: "kunci-MIDTRANS", webhookToken: null },
      { merchantId: DEMO, provider: "XENDIT", accessToken: "kunci-XENDIT", webhookToken: "tok" },
    ]);
    const conns = r.writes.filter((w) => w.table === "payment_connections" && w.op === "upsert");
    assert.deepEqual(conns.flatMap(rowsOf).map((x) => [x.provider, x.status, x.environment]), [
      ["MIDTRANS", "ACTIVE", "SANDBOX"],
      ["XENDIT", "ACTIVE", "SANDBOX"],
    ]);
    // Koneksi ditulis sebelum merchant_settings: order_pay_online butuh koneksi ACTIVE (BK101).
    assert.ok(r.log.indexOf("upsert:payment_connections") < r.log.indexOf("update:merchant_settings"));
    const merchantUpdate = r.writes.find((w) => w.table === "merchants" && rowsOf(w)[0].full_name);
    assert.equal(rowsOf(merchantUpdate!)[0].active_payment_provider, "XENDIT");
    assert.equal(rowsOf(merchantUpdate!)[0].subscription_tier, "STUDIO");
    const settings = rowsOf(r.writes.find((w) => w.table === "merchant_settings")!)[0];
    assert.equal(settings.order_pay_online, true);
  });

  it("tanpa koneksi sandbox pemilik: sandboxCopied false dan preset tetap ditulis", async () => {
    const r = recorder();
    const c = credDeps();
    const out = await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector: "restoran" }, c.deps);
    assert.deepEqual(out, { sandboxCopied: false });
    assert.equal(c.stored.length, 0);
    for (const t of ["services", "dining_tables", "menu_items", "vouchers", "merchant_banners", "bookings"]) {
      assert.ok(r.writes.some((w) => w.table === t && w.op === "insert"), t);
    }
    const settings = rowsOf(r.writes.find((w) => w.table === "merchant_settings")!)[0];
    assert.equal(settings.order_pay_online, false);
    assert.equal(settings.ordering_enabled, true);
  });

  it("galat RPC reset melempar tanpa menulis apa pun", async () => {
    const r = recorder({ fail: "rpc:reset_demo_merchant" });
    await assert.rejects(seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector: "salon" }, credDeps().deps));
    assert.equal(r.writes.length, 0);
  });

  it("galat tulis melempar", async () => {
    for (const fail of ["insert:services", "insert:bookings", "insert:booking_reminder_prefs", "delete:payment_connections", "update:merchants", "rpc:issue_booking_invoice", "insert:funnel_events", "update:invoices"]) {
      const r = recorder({ fail });
      await assert.rejects(seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector: "salon" }, credDeps().deps), fail);
    }
  });

  it("booking contoh jatuh di hari buka dan dalam jam buka, untuk setiap hari dalam seminggu", async () => {
    for (let d = 0; d < 7; d++) {
      const now = new Date(NOW.getTime() + d * 86_400_000);
      for (const sector of DEMO_SECTORS) {
        const r = recorder();
        await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector }, { ...credDeps().deps, now });
        const hours = demoPreset(sector as DemoSector).hours;
        const rows = bookingsOf(r.writes);
        assert.equal(rows.length, demoPreset(sector).sampleBookings.length);
        for (const b of rows) {
          const start = new Date(String(b.start_datetime));
          const end = new Date(String(b.end_datetime));
          const date = jakartaDateISO(start);
          const h = hours.find((x) => x.day_of_week === isoDayOfWeek(date));
          assert.ok(h, `${sector} ${date} hari tutup`);
          const wib = (t: Date) => new Date(t.getTime() + 7 * 3_600_000).toISOString().slice(11, 16);
          assert.ok(wib(start) >= h.start_time && wib(end) <= h.end_time && jakartaDateISO(end) === date, `${sector} ${wib(start)}-${wib(end)}`);
          assert.equal(Number(b.amount_due_now) + Number(b.amount_due_on_site), Number(b.service_price));
        }
      }
    }
  });

  it("PENDING mendatang kedaluwarsa now + 24 jam", async () => {
    const r = recorder();
    await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector: "salon" }, credDeps().deps);
    const pending = bookingsOf(r.writes).filter((b) => b.status === "PENDING");
    assert.ok(pending.length > 0);
    for (const b of pending) {
      assert.ok(new Date(String(b.start_datetime)) > NOW);
      assert.equal(b.expires_at, new Date(NOW.getTime() + 24 * 3_600_000).toISOString());
    }
  });

  it("setiap baris satu insert punya kunci yang sama (supabase-js mengisi kunci hilang dengan NULL)", async () => {
    for (const sector of DEMO_SECTORS) {
      const r = recorder();
      await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector }, credDeps().deps);
      for (const w of r.writes.filter((x) => Array.isArray(x.values))) {
        const keys = rowsOf(w).map((row) => Object.keys(row).sort().join());
        assert.equal(new Set(keys).size, 1, `${sector} ${w.table}`);
      }
    }
  });

  it("waktu booking masuk akal: created_at <= dibayar/batal <= jadwal, created_at <= now; ada pelanggan kembali", async () => {
    for (const sector of DEMO_SECTORS) {
      const r = recorder();
      await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector }, credDeps().deps);
      const rows = bookingsOf(r.writes);
      for (const b of rows) {
        const created = new Date(String(b.created_at));
        const start = new Date(String(b.start_datetime));
        assert.ok(created <= NOW && created < start, `${sector} created_at`);
        for (const col of ["paid_at", "cancelled_at", "paid_on_site_at"]) {
          if (b[col] == null) continue;
          const at = new Date(String(b[col]));
          assert.ok(created <= at && at <= NOW, `${sector} ${col}`);
          if (col !== "paid_on_site_at") assert.ok(at <= start, `${sector} ${col} setelah jadwal`);
        }
      }
      const phones = rows.map((b) => b.customer_whatsapp);
      assert.ok(new Set(phones).size < phones.length, `${sector} tanpa pelanggan kembali`);
    }
  });

  it("funnel: VIEW dan BOOKED per booking saat dibuat, PAID per booking lunas saat dibayar", async () => {
    const r = recorder();
    await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector: "lapangan" }, credDeps().deps);
    const events = r.writes.filter((w) => w.table === "funnel_events").flatMap(rowsOf);
    for (const b of bookingsOf(r.writes)) {
      const mine = events.filter((e) => e.session_id === b.session_id);
      assert.ok(b.session_id);
      assert.deepEqual(
        mine.map((e) => e.kind),
        b.status === "PAID" ? ["VIEW", "BOOKED", "PAID"] : ["VIEW", "BOOKED"],
      );
      const booked = mine.find((e) => e.kind === "BOOKED")!;
      assert.equal(booked.booking_id, b.id);
      assert.equal(booked.created_at, b.created_at);
      const paid = mine.find((e) => e.kind === "PAID");
      if (paid) assert.equal(paid.created_at, b.paid_at);
      assert.ok(String(mine[0].created_at) < String(b.created_at));
    }
  });

  it("tanggal invoice disetel ke waktu bayar, difilter akun demo", async () => {
    const r = recorder();
    await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector: "salon" }, credDeps().deps);
    const byId = new Map(bookingsOf(r.writes).map((b) => [b.id, b]));
    const updates = r.writes.filter((w) => w.table === "invoices");
    assert.equal(updates.length, r.rpcs.filter((x) => x.name === "issue_booking_invoice").length);
    for (const u of updates) {
      const bookingId = u.filters.find(([c]) => c === "booking_id")![1];
      const b = byId.get(bookingId)!;
      assert.ok(u.filters.some(([c, v]) => c === "merchant_id" && v === DEMO));
      assert.equal(rowsOf(u)[0].issued_at, b.paid_at ?? b.paid_on_site_at);
    }
  });

  it("invoice diterbitkan untuk booking lunas, urut jadwal", async () => {
    const r = recorder();
    await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector: "salon" }, credDeps().deps);
    const byId = new Map(bookingsOf(r.writes).map((b) => [b.id, b]));
    const issued = r.rpcs.filter((x) => x.name === "issue_booking_invoice").map((x) => byId.get(x.args.p_booking_id)!);
    assert.ok(issued.length > 0);
    for (const b of issued) assert.ok(b.status === "PAID" || b.paid_on_site_at);
    const starts = issued.map((b) => String(b.start_datetime));
    assert.deepEqual(starts, [...starts].sort());
  });

  it("setiap booking contoh punya booking_reminder_prefs dengan semua kanal mati", async () => {
    for (const sector of DEMO_SECTORS) {
      const r = recorder();
      await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector }, credDeps().deps);
      const prefs = r.writes.filter((w) => w.table === "booking_reminder_prefs").flatMap(rowsOf);
      assert.deepEqual(
        prefs.map((x) => x.booking_id).sort(),
        bookingsOf(r.writes).map((b) => b.id).sort(),
        sector,
      );
      for (const x of prefs) {
        assert.deepEqual(
          { whatsapp: x.whatsapp, email: x.email, day_before: x.day_before, same_day: x.same_day },
          { whatsapp: false, email: null, day_before: false, same_day: false },
        );
      }
      assert.ok(r.log.indexOf("insert:bookings") < r.log.indexOf("insert:booking_reminder_prefs"));
    }
  });

  it("koneksi sandbox demo yang tidak disalin dihapus; yang disalin dipertahankan", async () => {
    const r = recorder({ ownerConnections: [{ provider: "XENDIT", connection_mode: "MANUAL_KEY", provider_account_id: null, scope: null }] });
    await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector: "salon" }, credDeps().deps);
    const del = r.writes.filter((w) => w.table === "payment_connections" && w.op === "delete");
    assert.equal(del.length, 1);
    assert.deepEqual(del[0].filters, [
      ["merchant_id", DEMO],
      ["environment", "SANDBOX"],
      ["not.provider.in", "(XENDIT)"],
    ]);
    assert.ok(r.log.indexOf("upsert:payment_connections") < r.log.indexOf("delete:payment_connections"));
  });

  it("tanpa koneksi sandbox pemilik: semua koneksi sandbox demo dihapus", async () => {
    const r = recorder();
    await seedDemoMerchant(r.admin, { merchantId: DEMO, ownerId: OWNER, sector: "salon" }, credDeps().deps);
    const del = r.writes.filter((w) => w.table === "payment_connections" && w.op === "delete");
    assert.deepEqual(del.map((w) => w.filters), [[["merchant_id", DEMO], ["environment", "SANDBOX"]]]);
  });
});
