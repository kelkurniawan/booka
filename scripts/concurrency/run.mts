// Uji konkurensi checkout: banyak koneksi paralel ke Postgres uji lokal.
// Rencana dan alasan tiap skenario: docs/superpowers/security/2026-12-02-checkout-concurrency-audit.md
// bagian "Concurrency test plan". Jalankan setelah `npm run docker:test` selesai:
//   npm run test:concurrency
import { readFile } from "node:fs/promises";
import pg from "pg";

import { scenarios, type CallResult, type Caller, type Ctx, type Query } from "./scenarios.mjs";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:55432/postgres";
// max_connections bawaan postgres:17 = 100; sisakan untuk koneksi admin.
const MAX_WORKERS = 90;
const MAX_CALL_MS = 5_000;

const DAY = 86_400_000;
const HOUR = 3_600_000;
// WIB tetap UTC+7 tanpa musim panas.
function slot(day: number, hour: number): string {
  const jakartaMidnight = Math.floor((Date.now() + 7 * HOUR) / DAY) * DAY - 7 * HOUR;
  return new Date(jakartaMidnight + day * DAY + hour * HOUR).toISOString();
}

let phoneSeq = 0;
function phone(): string {
  phoneSeq += 1;
  return "+6285" + String(1_000_000 + phoneSeq).padStart(9, "0");
}

function makeCaller(client: pg.PoolClient, log: CallResult[]): Caller {
  const txn: Caller["txn"] = async (label, body, opts = {}) => {
    const started = performance.now();
    const result: CallResult = { label, ok: false, rows: [], rowCount: 0, ms: 0 };
    try {
      await client.query("begin");
      await client.query(`set local role ${opts.role ?? "service_role"}`);
      if (opts.sub) await client.query("select set_config('request.jwt.claim.sub', $1, true)", [opts.sub]);
      const q: Query = (sql, params) => client.query(sql, params);
      const r = await body(q);
      await client.query("commit");
      result.ok = true;
      result.rows = r.rows;
      result.rowCount = r.rowCount ?? 0;
    } catch (e) {
      const err = e as { code?: string; message?: string };
      result.code = err.code ?? "JS";
      result.message = err.message;
      await client.query("rollback").catch(() => undefined);
    }
    result.ms = performance.now() - started;
    log.push(result);
    return result;
  };
  return {
    txn,
    call: (label, sql, params, opts) => txn(label, (q) => q(sql, params), opts),
  };
}

// Semua worker memegang koneksinya lebih dulu, lalu dilepas bersama lewat satu promise.
async function runParallel(tasks: ((c: Caller) => Promise<unknown>)[], workers: number): Promise<CallResult[]> {
  const log: CallResult[] = [];
  const n = Math.min(workers, tasks.length);
  const pool = new pg.Pool({ connectionString: DATABASE_URL, max: n });
  const clients = await Promise.all(Array.from({ length: n }, () => pool.connect()));
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => (release = resolve));
  const running = clients.map(async (client, w) => {
    const caller = makeCaller(client, log);
    await barrier;
    for (let i = w; i < tasks.length; i += n) await tasks[i](caller);
  });
  release();
  try {
    await Promise.all(running);
  } finally {
    clients.forEach((c) => c.release());
    await pool.end();
  }
  return log;
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
}

async function main() {
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  const seed = await readFile(new URL("../../supabase/tests/concurrency/seed.sql", import.meta.url), "utf8");
  await admin.query(seed);

  const ctx: Ctx = { admin, slot, phone };
  let failed = 0;
  for (const s of scenarios) {
    const started = performance.now();
    let detail: string | null;
    let stats = "";
    try {
      await s.setup?.(ctx);
      const log = await runParallel(s.tasks(ctx), s.workers ?? MAX_WORKERS);
      const ms = log.map((r) => r.ms);
      stats = `${log.length} panggilan, p50 ${percentile(ms, 50).toFixed(0)} ms, p99 ${percentile(ms, 99).toFixed(0)} ms, maks ${Math.max(...ms).toFixed(0)} ms`;
      // Asersi global: tanpa deadlock, 55P03 hanya bila diizinkan, setiap panggilan di bawah 5 detik.
      const unexpected = log.filter((r) => !r.ok && !s.allowed.includes(r.code ?? ""));
      const slow = log.filter((r) => r.ms >= MAX_CALL_MS);
      if (unexpected.length > 0) {
        const codes = [...new Set(unexpected.map((r) => `${r.code} ${r.message}`))].slice(0, 3);
        detail = `${unexpected.length} galat tak terduga: ${codes.join(" | ")}`;
      } else if (slow.length > 0) {
        detail = `${slow.length} panggilan >= ${MAX_CALL_MS} ms`;
      } else {
        detail = await s.check(ctx, log);
      }
    } catch (e) {
      detail = `harness: ${(e as Error).message}`;
    }
    const took = `${((performance.now() - started) / 1000).toFixed(1)} s`;
    if (detail === null) {
      console.log(`PASS ${s.id} ${s.title} (${stats}; ${took})`);
    } else {
      failed += 1;
      console.log(`FAIL ${s.id}: ${detail} (${stats}; ${took})`);
    }
  }
  await admin.end();
  console.log(failed === 0 ? `Semua ${scenarios.length} skenario lulus.` : `${failed} skenario gagal.`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
