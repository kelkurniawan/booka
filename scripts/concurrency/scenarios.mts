// Skenario S1 sampai S20 dari docs/superpowers/security/2026-12-02-checkout-concurrency-audit.md
// ("Concurrency test plan"). Fixture tetap ada di supabase/tests/concurrency/seed.sql;
// baris yang bergantung waktu dibuat setup tiap skenario.
import { randomUUID } from "node:crypto";
import type pg from "pg";

export type Row = Record<string, unknown>;
export type Query = (sql: string, params?: unknown[]) => Promise<pg.QueryResult<Row>>;
export type CallOpts = { role?: "service_role" | "authenticated"; sub?: string };
export type CallResult = {
  label: string;
  ok: boolean;
  code?: string;
  message?: string;
  rows: Row[];
  rowCount: number;
  ms: number;
};
export type Caller = {
  call(label: string, sql: string, params?: unknown[], opts?: CallOpts): Promise<CallResult>;
  txn(label: string, body: (q: Query) => Promise<pg.QueryResult<Row>>, opts?: CallOpts): Promise<CallResult>;
};
export type Ctx = { admin: pg.Client; slot(day: number, hour: number): string; phone(): string };
type Task = (c: Caller) => Promise<unknown>;
export type Scenario = {
  id: string;
  title: string;
  // SQLSTATE yang boleh muncul; selain ini skenario gagal.
  allowed: string[];
  workers?: number;
  setup?(ctx: Ctx): Promise<void>;
  tasks(ctx: Ctx): Task[];
  // null = lulus, selain itu alasan gagal.
  check(ctx: Ctx, log: CallResult[]): Promise<string | null>;
};

const M1 = "c0c0c0c0-0000-0000-0000-000000000001";
const M2 = "c0c0c0c0-0000-0000-0000-000000000002";
const M3 = "c0c0c0c0-0000-0000-0000-000000000003";
const M4 = "c0c0c0c0-0000-0000-0000-000000000004";
const M5 = "c0c0c0c0-0000-0000-0000-000000000005";
const SVC_NONE = "c0c0c0c0-5e00-0000-0000-000000000001";
const SVC_COURT = "c0c0c0c0-5e00-0000-0000-000000000002";
const SVC_STAFF = "c0c0c0c0-5e00-0000-0000-000000000003";
const SVC_AREA = "c0c0c0c0-5e00-0000-0000-000000000004";
const SVC_TABLE = "c0c0c0c0-5e00-0000-0000-000000000005";
const SVC_M4 = "c0c0c0c0-5e00-0000-0000-000000000006";
const SVC_STARTER = "c0c0c0c0-5e00-0000-0000-000000000007";
const ITEMS = JSON.stringify([{ id: "c0c0c0c0-1000-0000-0000-000000000001", qty: 1 }]);
const ITEM_TOTAL = 10_000;
// Metode Midtrans (semua kecuali dana, ovo), sama dengan payment_methods M1 di seed.
const METHODS = ["qris", "va_bca", "va_bni", "va_bri", "va_mandiri", "va_permata", "gopay", "shopeepay", "card",
  "alfamart", "indomaret"];

const times = <T,>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
const okCount = (log: CallResult[], label?: string) => log.filter((r) => r.ok && (!label || r.label === label)).length;
const codeCount = (log: CallResult[], code: string) => log.filter((r) => r.code === code).length;
const summary = (log: CallResult[]) => {
  const m = new Map<string, number>();
  for (const r of log) m.set(r.ok ? "ok" : r.code!, (m.get(r.ok ? "ok" : r.code!) ?? 0) + 1);
  return [...m].map(([k, v]) => `${k}=${v}`).join(" ");
};
// Kumpulkan pelanggaran; null bila semua terpenuhi.
function verdict(log: CallResult[], checks: [boolean, string][]): string | null {
  const bad = checks.filter(([ok]) => !ok).map(([, msg]) => msg);
  return bad.length ? `${bad.join("; ")} [${summary(log)}]` : null;
}
async function one<T = unknown>(admin: pg.Client, sql: string, params?: unknown[]): Promise<T> {
  const r = await admin.query(sql, params);
  return Object.values(r.rows[0] ?? {})[0] as T;
}
const results = (log: CallResult[], label: string) =>
  log.filter((r) => r.ok && r.label === label).map((r) => String(Object.values(r.rows[0] ?? {})[0]));

type BookArgs = { merchant: string; service: string; start: string; phone: string; voucher?: string;
  party?: number; duration?: number };
const book = (c: Caller, a: BookArgs) =>
  c.call("create_booking", `select id, status, staff_id, court_id, table_id, joined_table_id
    from public.create_booking(p_merchant_id => $1::uuid, p_service_id => $2::uuid,
      p_start_datetime => $3::timestamptz, p_customer_name => 'Tamu konkuren', p_customer_whatsapp => $4,
      p_voucher_code => $5::text, p_party_size => $6::integer, p_duration_minutes => $7::integer)`,
  [a.merchant, a.service, a.start, a.phone, a.voucher ?? null, a.party ?? null, a.duration ?? null]);

const tableOrder = (c: Caller, qr: string, key: string) =>
  c.call("create_table_order", `select order_id from public.create_table_order($1, $2::uuid, $3::jsonb, 'Tamu', null,
    'CASHIER', $4)`, [qr, key, ITEMS, ITEM_TOTAL]);

const holdingAt = (admin: pg.Client, merchant: string, start: string) =>
  one<number>(admin, `select count(*)::int from public.bookings where merchant_id = $1 and start_datetime = $2
    and public.booking_holds_slot(status, expires_at)`, [merchant, start]);

// Booking PENDING langsung (seperti hasil create_booking FULL), opsional dengan satu kode QRIS PENDING.
async function pendingBooking(ctx: Ctx, merchant: string, start: string, expiresIn: string, withPayment = false) {
  const id = await one<string>(ctx.admin, `insert into public.bookings (merchant_id, service_name, service_price,
      duration_minutes, start_datetime, end_datetime, customer_name, customer_whatsapp, status, payment_mode,
      amount_due_now, amount_due_on_site, expires_at)
    values ($1, 'Konkuren', 100000, 60, $2::timestamptz, $2::timestamptz + interval '60 minutes', 'Pelanggan',
      $3, 'PENDING', 'FULL', 50000, 50000, now() + $4::interval) returning id`, [merchant, start, ctx.phone(), expiresIn]);
  const paymentId = withPayment
    ? await one<string>(ctx.admin, `insert into public.booking_payments (merchant_id, booking_id, provider, method,
          reference, amount, status, expires_at)
        select merchant_id, id, 'MIDTRANS', 'qris', 'bkp_' || replace(id::text, '-', '') || '_1', 50000, 'PENDING',
          expires_at from public.bookings where id = $1 returning id`, [id])
    : null;
  return { id, paymentId };
}

// Pesanan ONLINE langsung, opsional dengan satu pembayaran gateway PENDING.
async function onlineOrder(ctx: Ctx, withPayment: boolean) {
  const id = await one<string>(ctx.admin, `insert into public.orders (merchant_id, table_label, code, idempotency_key,
      customer_name, payment_method, subtotal, total, expires_at)
    values ($1, 'Meja konkuren', 'K' || floor(random() * 1e6)::int, gen_random_uuid(), 'Tamu', 'ONLINE', $2, $2,
      now() + interval '20 minutes') returning id`, [M4, ITEM_TOTAL]);
  const paymentId = withPayment
    ? await one<string>(ctx.admin, `insert into public.order_payments (merchant_id, order_id, source, provider,
          reference, amount, expires_at)
        values ($1, $2::uuid, 'GATEWAY', 'MIDTRANS', 'ord_' || replace($2::uuid::text, '-', '') || '_1', $3,
          now() + interval '20 minutes') returning id`, [M4, id, ITEM_TOTAL])
    : null;
  const token = await one<string>(ctx.admin, "select access_token from public.orders where id = $1", [id]);
  return { id, paymentId, token };
}

const markPaid = (c: Caller, bookingId: string) =>
  c.call("mark_paid", `update public.bookings set status = 'PAID', paid_at = now()
    where id = $1 and status = 'PENDING' returning id`, [bookingId]);

const invoiceCounter = (admin: pg.Client, merchant: string) =>
  one<number>(admin, `select coalesce((select last from public.invoice_counters where merchant_id = $1
    and period = to_char(now() at time zone 'Asia/Jakarta', 'YYYYMM')), 0)`, [merchant]);

// Status tiap state yang dibagi antara setup, tasks, dan check.
let s1Start = "", s2Start = "", s3Start = "", s4Start = "", s5Start = "", s9Start = "";
let s9: { id: string; paymentId: string | null } = { id: "", paymentId: null };
let s10 = { id: "", counterBefore: 0 };
let s11: { id: string; paymentId: string | null } = { id: "", paymentId: null };
const s12Key = randomUUID();
let s14 = { id: "", token: "" };
let s15Bookings: string[] = [];
let s15Payments: (string | null)[] = [];
let s16Rows: string[] = [];
const s17Ip = `konkuren-${randomUUID()}`;
let s19: { id: string; paymentId: string | null }[] = [];
let s20Booking = "";

export const scenarios: Scenario[] = [
  {
    id: "S1",
    title: "20 x create_booking slot NONE yang sama",
    allowed: ["23P01"],
    tasks: (ctx) => {
      s1Start = ctx.slot(30, 10);
      return times(20, () => (c: Caller) => book(c, { merchant: M1, service: SVC_NONE, start: s1Start, phone: ctx.phone() }));
    },
    check: async (ctx, log) => verdict(log, [
      [okCount(log) === 1, `berhasil ${okCount(log)}, harap 1`],
      [codeCount(log, "23P01") === 19, "harap 19 x 23P01"],
      [(await holdingAt(ctx.admin, M1, s1Start)) === 1, "slot dipegang lebih dari satu booking"],
    ]),
  },
  {
    id: "S2",
    title: "20 x create_booking STUDIO dua staf, staf siapa saja",
    allowed: ["BK002"],
    tasks: (ctx) => {
      s2Start = ctx.slot(30, 10);
      return times(20, () => (c: Caller) => book(c, { merchant: M2, service: SVC_STAFF, start: s2Start, phone: ctx.phone() }));
    },
    check: async (ctx, log) => {
      const staff = await one<number>(ctx.admin, `select count(distinct staff_id)::int from public.bookings
        where merchant_id = $1 and start_datetime = $2 and public.booking_holds_slot(status, expires_at)`, [M2, s2Start]);
      return verdict(log, [
        [okCount(log) === 2, `berhasil ${okCount(log)}, harap 2`],
        [codeCount(log, "BK002") === 18, "harap 18 x BK002"],
        [(await holdingAt(ctx.admin, M2, s2Start)) === 2 && staff === 2, "harap 2 baris dengan staf berbeda"],
      ]);
    },
  },
  {
    id: "S3",
    title: "20 x create_booking AREA 3 tamu, kapasitas 10",
    allowed: ["BK060"],
    tasks: (ctx) => {
      s3Start = ctx.slot(30, 19);
      return times(20, () => (c: Caller) =>
        book(c, { merchant: M3, service: SVC_AREA, start: s3Start, phone: ctx.phone(), party: 3 }));
    },
    check: async (ctx, log) => {
      const seats = await one<number>(ctx.admin, `select public.seats_in_use($1, $2::timestamptz,
        $2::timestamptz + interval '90 minutes', null)::int`, [M3, s3Start]);
      return verdict(log, [
        [okCount(log) === 3, `berhasil ${okCount(log)}, harap 3`],
        [codeCount(log, "BK060") === 17, "harap 17 x BK060"],
        [seats <= 10, `kursi terpakai ${seats} > 10`],
      ]);
    },
  },
  {
    id: "S4",
    title: "20 x create_booking mode TABLE, dua meja",
    allowed: ["BK060"],
    tasks: (ctx) => {
      s4Start = ctx.slot(30, 19);
      return times(20, () => (c: Caller) =>
        book(c, { merchant: M4, service: SVC_TABLE, start: s4Start, phone: ctx.phone(), party: 2 }));
    },
    check: async (ctx, log) => {
      const doubled = await one<number>(ctx.admin, `select count(*)::int from (
        select t from public.bookings b, unnest(array[b.table_id, b.joined_table_id]) t
         where b.merchant_id = $1 and t is not null and public.booking_holds_slot(b.status, b.expires_at)
           and tstzrange(b.start_datetime, b.end_datetime) && tstzrange($2::timestamptz, $2::timestamptz + interval '90 minutes')
         group by t having count(*) > 1) x`, [M4, s4Start]);
      return verdict(log, [
        [okCount(log) === 2, `berhasil ${okCount(log)}, harap 2`],
        [codeCount(log, "BK060") === 18, "harap 18 x BK060"],
        [doubled === 0, `${doubled} meja dipakai dua booking`],
      ]);
    },
  },
  {
    id: "S5",
    title: "20 x create_booking lapangan \"Mana saja\", dua lapangan",
    allowed: ["BK072"],
    tasks: (ctx) => {
      s5Start = ctx.slot(30, 15);
      return times(20, () => (c: Caller) =>
        book(c, { merchant: M1, service: SVC_COURT, start: s5Start, phone: ctx.phone(), duration: 60 }));
    },
    check: async (ctx, log) => {
      const courts = await one<number>(ctx.admin, `select count(distinct court_id)::int from public.bookings
        where merchant_id = $1 and start_datetime = $2 and court_id is not null
          and public.booking_holds_slot(status, expires_at)`, [M1, s5Start]);
      return verdict(log, [
        [okCount(log) === 2, `berhasil ${okCount(log)}, harap 2`],
        [codeCount(log, "BK072") === 18, "harap 18 x BK072"],
        [courts === 2, `lapangan berbeda ${courts}, harap 2`],
      ]);
    },
  },
  {
    id: "S6",
    title: "20 x create_booking voucher kuota 3, nomor berbeda",
    allowed: ["BK052"],
    tasks: (ctx) => times(20, (i) => (c: Caller) => book(c, { merchant: M1, service: SVC_NONE,
      start: ctx.slot(31 + Math.floor(i / 10), 8 + (i % 10)), phone: ctx.phone(), voucher: "KONKQ3" })),
    check: async (ctx, log) => {
      const used = await one<number>(ctx.admin, `select count(*)::int from public.bookings where merchant_id = $1
        and voucher_code = 'KONKQ3' and public.booking_holds_slot(status, expires_at)`, [M1]);
      return verdict(log, [
        [used <= 3, `voucher dipakai ${used} > 3`],
        [okCount(log) === 3 && codeCount(log, "BK052") === 17, "harap 3 berhasil, 17 x BK052"],
      ]);
    },
  },
  {
    id: "S7",
    title: "10 x create_booking voucher satu per nomor, nomor sama",
    allowed: ["BK053"],
    tasks: (ctx) => {
      const p = ctx.phone();
      return times(10, (i) => (c: Caller) =>
        book(c, { merchant: M1, service: SVC_NONE, start: ctx.slot(33, 8 + i), phone: p, voucher: "KONKP1" }));
    },
    check: async (ctx, log) => {
      const used = await one<number>(ctx.admin, `select count(*)::int from public.bookings where merchant_id = $1
        and voucher_code = 'KONKP1' and public.booking_holds_slot(status, expires_at)`, [M1]);
      return verdict(log, [
        [used === 1, `voucher dipakai ${used}, harap 1`],
        [okCount(log) === 1 && codeCount(log, "BK053") === 9, "harap 1 berhasil, 9 x BK053"],
      ]);
    },
  },
  {
    id: "S8",
    title: "20 x create_booking STARTER satu di bawah kuota",
    allowed: ["P0002"],
    tasks: (ctx) => times(20, (i) => (c: Caller) => book(c, { merchant: M5, service: SVC_STARTER,
      start: ctx.slot(30 + Math.floor(i / 14), 7 + (i % 14)), phone: ctx.phone() })),
    check: async (ctx, log) => {
      const used = await one<number>(ctx.admin, "select public.count_bookings_this_month($1)", [M5]);
      return verdict(log, [
        [used <= 10, `kuota terpakai ${used} > 10`],
        [okCount(log) === 1 && codeCount(log, "P0002") === 19, "harap 1 berhasil, 19 x P0002"],
      ]);
    },
  },
  {
    id: "S9",
    title: "X PENDING lewat tenggang: 10 x settle_booking_payment + 10 x create_booking slot X",
    allowed: ["23P01"],
    setup: async (ctx) => {
      s9Start = ctx.slot(34, 10);
      s9 = await pendingBooking(ctx, M1, s9Start, "-6 minutes", true);
    },
    tasks: (ctx) => times(20, (i) => (c: Caller) => i % 2 === 0
      ? c.call("settle", "select public.settle_booking_payment($1, 50000, 'txn-s9')", [s9.paymentId])
      : book(c, { merchant: M1, service: SVC_NONE, start: s9Start, phone: ctx.phone() })),
    check: async (ctx, log) => {
      const x = (await ctx.admin.query(`select b.status, b.late_paid_at is not null as late, p.status as payment
        from public.bookings b join public.booking_payments p on p.booking_id = b.id where b.id = $1`, [s9.id])).rows[0];
      const others = await one<number>(ctx.admin, `select count(*)::int from public.bookings where merchant_id = $1
        and start_datetime = $2 and id <> $3 and public.booking_holds_slot(status, expires_at)`, [M1, s9Start, s9.id]);
      const settled = results(log, "settle").filter((r) => r === "PAID").length;
      return verdict(log, [
        [(x.status === "PAID" && others === 0) || (x.status === "CANCELLED" && others === 1),
          `X ${x.status} dan ${others} booking baru memegang slot`],
        [x.status !== "CANCELLED" || (x.payment === "DUPLICATE" && x.late === true),
          "uang telat untuk X yang batal tidak tercatat (DUPLICATE + late_paid_at)"],
        [settled === (x.status === "PAID" ? 1 : 0), `${settled} hasil PAID`],
      ]);
    },
  },
  {
    id: "S10",
    title: "20 x UPDATE PAID bersyarat pada satu booking PENDING",
    allowed: [],
    setup: async (ctx) => {
      const b = await pendingBooking(ctx, M1, ctx.slot(35, 10), "15 minutes");
      s10 = { id: b.id, counterBefore: await invoiceCounter(ctx.admin, M1) };
    },
    tasks: () => times(20, () => (c: Caller) => markPaid(c, s10.id)),
    check: async (ctx, log) => {
      const rows = log.reduce((n, r) => n + r.rowCount, 0);
      const invoices = await one<number>(ctx.admin, "select count(*)::int from public.invoices where booking_id = $1", [s10.id]);
      const delta = (await invoiceCounter(ctx.admin, M1)) - s10.counterBefore;
      return verdict(log, [
        [rows === 1, `${rows} panggilan melaporkan 1 baris, harap 1`],
        [invoices === 1, `${invoices} invoice, harap 1`],
        [delta === 1, `invoice_counters naik ${delta}, harap 1`],
      ]);
    },
  },
  {
    id: "S11",
    title: "10 x settle_order_payment + 5 x mark_order_paid_cashier pesanan sama",
    allowed: ["BK096"],
    setup: async (ctx) => {
      s11 = await onlineOrder(ctx, true);
    },
    tasks: () => times(15, (i) => (c: Caller) => i % 3 === 2
      ? c.call("cashier", "select public.mark_order_paid_cashier($1, 'TUNAI')", [s11.id], { role: "authenticated", sub: M4 })
      : c.call("settle", "select public.settle_order_payment($1, $2, 'qris', 'txn-s11')", [s11.paymentId, ITEM_TOTAL])),
    check: async (ctx, log) => {
      const r = (await ctx.admin.query(`select o.payment_state,
          (select count(*)::int from public.order_payments p where p.order_id = o.id and p.status = 'PAID') as paid,
          (select count(*)::int from public.invoices i where i.order_id = o.id) as invoices
        from public.orders o where o.id = $1`, [s11.id])).rows[0];
      const settle = results(log, "settle");
      const transitions = settle.filter((x) => x === "PAID").length + okCount(log, "cashier");
      return verdict(log, [
        [r.payment_state === "PAID", `pesanan ${r.payment_state}`],
        [r.paid === 1, `${r.paid} pembayaran PAID, harap 1`],
        [r.invoices === 1, `${r.invoices} invoice, harap 1`],
        [transitions === 1, `${transitions} transisi lunas, harap 1`],
        [settle.every((x) => ["PAID", "ALREADY", "DUPLICATE"].includes(x)), `hasil settle ${settle.join(",")}`],
      ]);
    },
  },
  {
    id: "S12",
    title: "10 x create_table_order kunci idempoten sama",
    allowed: [],
    tasks: () => times(10, () => (c: Caller) => tableOrder(c, "konkuren-q21", s12Key)),
    check: async (ctx, log) => {
      const ids = new Set(results(log, "create_table_order"));
      const rows = await one<number>(ctx.admin, `select count(*)::int from public.orders where merchant_id = $1
        and idempotency_key = $2`, [M4, s12Key]);
      return verdict(log, [
        [rows === 1, `${rows} pesanan, harap 1`],
        [ids.size === 1 && okCount(log) === 10, `${ids.size} order_id berbeda dari ${okCount(log)} panggilan`],
      ]);
    },
  },
  {
    id: "S13",
    title: "10 x create_table_order meja sama, kunci berbeda",
    allowed: ["BK093"],
    tasks: () => times(10, () => (c: Caller) => tableOrder(c, "konkuren-q22", randomUUID())),
    check: async (ctx, log) => {
      const unpaid = await one<number>(ctx.admin, `select count(*)::int from public.orders o
        join public.dining_tables t on t.id = o.table_id
        where t.qr_token = 'konkuren-q22' and o.payment_state = 'UNPAID' and o.status <> 'CANCELLED'`);
      return verdict(log, [
        [unpaid <= 5, `${unpaid} pesanan belum lunas > 5`],
        [okCount(log) === 5 && codeCount(log, "BK093") === 5, "harap 5 berhasil, 5 x BK093"],
      ]);
    },
  },
  {
    id: "S14",
    title: "10 x start_order_payment token sama sebelum link jadi",
    allowed: ["BK111"],
    setup: async (ctx) => {
      s14 = await onlineOrder(ctx, false);
    },
    tasks: () => times(10, () => (c: Caller) =>
      c.call("start", "select payment_id from public.start_order_payment($1, 'MIDTRANS')", [s14.token])),
    check: async (ctx, log) => {
      const pending = await one<number>(ctx.admin, `select count(*)::int from public.order_payments
        where order_id = $1 and source = 'GATEWAY' and status = 'PENDING'`, [s14.id]);
      return verdict(log, [
        [pending === 1, `${pending} baris GATEWAY PENDING, harap 1`],
        [okCount(log) === 1 && codeCount(log, "BK111") === 9, "harap 1 berhasil, 9 x BK111"],
      ]);
    },
  },
  {
    id: "S15",
    title: "50 x settle_order_payment + 50 x UPDATE PAID booking satu merchant",
    allowed: [],
    setup: async (ctx) => {
      s15Bookings = [];
      s15Payments = [];
      for (let i = 0; i < 50; i += 1) {
        s15Bookings.push((await pendingBooking(ctx, M4, ctx.slot(60 + Math.floor(i / 14), 7 + (i % 14)), "15 minutes")).id);
        s15Payments.push((await onlineOrder(ctx, true)).paymentId);
      }
    },
    tasks: () => times(100, (i) => (c: Caller) => i % 2 === 0
      ? c.call("settle", "select public.settle_order_payment($1, $2, 'qris', null)", [s15Payments[i / 2], ITEM_TOTAL])
      : markPaid(c, s15Bookings[(i - 1) / 2])),
    check: async (ctx, log) => {
      const r = (await ctx.admin.query(`select count(*)::int as n, count(distinct number)::int as uniq,
          coalesce(max(seq) - min(seq) + 1, 0)::int as span
        from (select number, split_part(number, '-', 3)::int as seq from public.invoices
               where merchant_id = $1 and split_part(number, '-', 2) = to_char(now() at time zone 'Asia/Jakarta', 'YYYYMM')) x`,
      [M4])).rows[0];
      const paid = results(log, "settle").filter((x) => x === "PAID").length;
      const marked = log.filter((x) => x.label === "mark_paid" && x.rowCount === 1).length;
      return verdict(log, [
        [paid === 50 && marked === 50, `${paid} pesanan dan ${marked} booking lunas, harap 50 dan 50`],
        [r.n === r.uniq, `${r.n} invoice, ${r.uniq} nomor unik`],
        [r.span === r.n, `nomor invoice bercelah: rentang ${r.span}, jumlah ${r.n}`],
        [r.n >= 100, `${r.n} invoice, harap >= 100`],
      ]);
    },
  },
  {
    id: "S16",
    title: "reap_expired_bookings() paralel dengan 10 x create_booking, 20 PENDING kedaluwarsa",
    allowed: [],
    setup: async (ctx) => {
      s16Rows = [];
      for (let i = 0; i < 20; i += 1) {
        const b = await pendingBooking(ctx, M1, ctx.slot(36 + Math.floor(i / 15), 7 + (i % 15)), "-10 minutes", i % 2 === 0);
        s16Rows.push(b.id);
      }
    },
    tasks: (ctx) => [
      ...times(3, () => (c: Caller) => c.call("reap", "select public.reap_expired_bookings()")),
      ...times(10, (i) => (c: Caller) => book(c, { merchant: M1, service: SVC_NONE, start: ctx.slot(38, 8 + i), phone: ctx.phone() })),
    ],
    check: async (ctx, log) => {
      const r = (await ctx.admin.query(`select count(*) filter (where status <> 'CANCELLED')::int as live,
          (select count(*)::int from public.booking_payments p where p.booking_id = any ($1::uuid[]) and p.status <> 'EXPIRED') as open
        from public.bookings where id = any ($1::uuid[])`, [s16Rows])).rows[0];
      return verdict(log, [
        [okCount(log) === 13, "harap semua 13 panggilan berhasil"],
        [r.live === 0, `${r.live} booking kedaluwarsa belum dibatalkan`],
        [r.open === 0, `${r.open} kode bayar belum EXPIRED`],
      ]);
    },
  },
  {
    id: "S17",
    title: "30 x check_booking_rate_limit ip sama",
    allowed: [],
    tasks: () => times(30, () => (c: Caller) =>
      c.call("limit", "select public.check_booking_rate_limit($1, $2)", [s17Ip, M1])),
    check: async (_ctx, log) => {
      const passed = results(log, "limit").filter((x) => x === "true").length;
      return verdict(log, [[passed === 3, `${passed} lolos, harap 3`]]);
    },
  },
  {
    id: "S18",
    title: "200 x create_booking dan create_table_order satu merchant",
    // Tunggu kunci di atas 3 detik wajib muncul sebagai 55P03, bukan menggantung.
    allowed: ["55P03", "BK093"],
    tasks: (ctx) => times(200, (i) => {
      const k = Math.floor(i / 2);
      return (c: Caller) => i % 2 === 0
        ? book(c, { merchant: M4, service: SVC_M4, start: ctx.slot(70 + Math.floor(k / 14), 7 + (k % 14)), phone: ctx.phone() })
        : tableOrder(c, `konkuren-q${1 + (k % 20)}`, randomUUID());
    }),
    check: async (_ctx, log) => {
      console.log(`     S18 hasil: ${summary(log)}`);
      return verdict(log, [[okCount(log) > 0, "tidak ada panggilan yang berhasil"]]);
    },
  },
  {
    id: "S19",
    title: "ganti metode paralel dengan settle_booking_payment kode lama (10 booking)",
    allowed: ["BK113"],
    setup: async (ctx) => {
      s19 = [];
      for (let i = 0; i < 10; i += 1) s19.push(await pendingBooking(ctx, M1, ctx.slot(39, 8 + i), "15 minutes", true));
    },
    tasks: () => s19.flatMap((b) => [
      async (c: Caller) => {
        const s = await c.call("start", "select payment_id from public.start_booking_payment($1, 'va_bca', 'MIDTRANS')", [b.id]);
        if (s.ok) {
          await c.call("complete", `select public.complete_booking_payment($1, '{"url":"https://bayar.example/va"}'::jsonb,
            'txn-new')`, [s.rows[0].payment_id]);
        }
      },
      (c: Caller) => c.call("settle", "select public.settle_booking_payment($1, 50000, 'txn-old')", [b.paymentId]),
    ]),
    check: async (ctx, log) => {
      const bad = (await ctx.admin.query(`select b.id, b.status,
          count(*) filter (where p.status = 'PAID') as paid,
          count(*) filter (where p.status in ('CREATING', 'PENDING', 'SUPERSEDED')) as open,
          bool_or(p.status = 'PAID' and p.reference = b.payment_reference) as ref_ok
        from public.bookings b join public.booking_payments p on p.booking_id = b.id
        where b.id = any ($1::uuid[]) group by b.id, b.status
        having b.status <> 'PAID' or count(*) filter (where p.status = 'PAID') <> 1
            or count(*) filter (where p.status in ('CREATING', 'PENDING', 'SUPERSEDED')) > 0
            or not coalesce(bool_or(p.status = 'PAID' and p.reference = b.payment_reference), false)`,
      [s19.map((b) => b.id)])).rows;
      const paid = results(log, "settle").filter((x) => x === "PAID").length;
      return verdict(log, [
        [bad.length === 0, `${bad.length} booking melanggar: ${JSON.stringify(bad[0] ?? {})}`],
        [paid === 10, `${paid} settle PAID, harap 10`],
      ]);
    },
  },
  {
    id: "S20",
    title: "10 x ganti metode paralel pada satu booking (start lalu complete)",
    allowed: ["BK111"],
    setup: async (ctx) => {
      s20Booking = (await pendingBooking(ctx, M1, ctx.slot(41, 10), "15 minutes")).id;
    },
    tasks: () => times(10, (i) => async (c: Caller) => {
      const s = await c.call("start", "select payment_id from public.start_booking_payment($1, $2, 'MIDTRANS')",
        [s20Booking, METHODS[i]]);
      if (s.ok) {
        await c.call("complete", `select public.complete_booking_payment($1, '{"url":"https://bayar.example"}'::jsonb, null)`,
          [s.rows[0].payment_id]);
      }
    }),
    check: async (ctx, log) => {
      const r = (await ctx.admin.query(`select count(*) filter (where status = 'PENDING')::int as pending,
          count(*) filter (where status = 'CREATING')::int as creating
        from public.booking_payments where booking_id = $1`, [s20Booking])).rows[0];
      return verdict(log, [
        [okCount(log, "start") >= 1, "tidak ada ganti metode yang berhasil"],
        [r.pending <= 1, `${r.pending} kode PENDING, harap paling banyak 1`],
        [r.creating === 0, `${r.creating} kode CREATING tertinggal`],
      ]);
    },
  },
  {
    id: "S20b",
    title: "40 x ganti metode paralel (start dan complete satu transaksi): batas 20 percobaan",
    allowed: ["BK112"],
    tasks: () => times(40, (i) => (c: Caller) => c.txn("switch", async (q) => {
      const s = await q("select payment_id from public.start_booking_payment($1, $2, 'MIDTRANS')", [s20Booking, METHODS[i % METHODS.length]]);
      await q(`select public.complete_booking_payment($1, '{"url":"https://bayar.example"}'::jsonb, null)`, [s.rows[0].payment_id]);
      return s;
    })),
    check: async (ctx, log) => {
      const r = (await ctx.admin.query(`select count(*)::int as total,
          count(*) filter (where status = 'PENDING')::int as pending,
          count(*) filter (where status = 'CREATING')::int as creating
        from public.booking_payments where booking_id = $1`, [s20Booking])).rows[0];
      return verdict(log, [
        [r.total === 20, `${r.total} percobaan, harap tepat 20`],
        [codeCount(log, "BK112") >= 1, "BK112 tidak pernah muncul"],
        [r.pending <= 1 && r.creating === 0, `${r.pending} PENDING, ${r.creating} CREATING`],
      ]);
    },
  },
];
