# Checkout concurrency and correctness audit

Date: 2026-12-02. Scope: `origin/main` at `73d9832` (read through `git archive`, the
working tree branch `fitur/keamanan` was not used). Read-only review: nothing was run
against any database, production was not touched, the Supabase CLI was not used.

Function locations name the latest migration that defines each function
(`grep -l "function public.<name>(" supabase/migrations/* | sort | tail -1`).

## Summary

No path was found that lets two bookings hold the same slot, court, table or seat
beyond capacity, or that flips one payment to PAID twice. The serious problems are
all at the money boundary: a payment that the gateway accepts can land on a row the
database has already cancelled or expired, and on the booking side that leaves no
durable trace.

| ID | Severity | Area | Finding |
| --- | --- | --- | --- |
| F1 | High | Booking webhook, reap, cron | Payment accepted near `expires_at` lands after the booking was reaped: booking stays CANCELLED, slot can be resold, money only logged with `console.warn` |
| F2 | Medium | Dashboard cancel | Merchant can cancel a PENDING booking whose QR is still live; a later payment hits F1 |
| F3 | Medium | Table orders | Gateway checkout can outlive the order (`Math.max(60, ...)`, Snap minutes rounded up) and DB-only expiry on cashier pay, guest cancel, switch method leaves the gateway link payable: double charge needing manual refund |
| F4 | Medium | `start_order_payment` | Two "Bayar" taps create two live gateway checkouts (reuse requires `checkout_url is not null`) |
| F5 | Medium | `/api/pesanan/[token]/bayar` | Claim is never released when the function hangs or is killed (no fetch timeout on charge creation): every tap returns 409 until the booking expires |
| F6 | Medium | All lock-taking RPCs | No `lock_timeout`: one merchant-wide advisory lock serializes bookings, table orders, settlement and kitchen status; a burst queues PostgREST connections for every tenant |
| F7 | Medium | Rate-limit RPCs | `check_booking_rate_limit`, `check_voucher_rate_limit`, `check_event_rate_limit` insert then count without serialization: a parallel burst passes the limit |
| F8 | Medium | `POST /api/bookings` | No idempotency key: a retry after a lost response creates a second booking whenever the engine can pick another staff, court, table or seat |
| F9 | Low | Cron vs inline reap | Two multi-row UPDATEs over the same expired rows in different index order can deadlock (40P01) |
| F10 | Low | Booking charge writes | `cancelPending` and the `payment_url` write in `chargeBooking` have no status filter |
| F11 | Low | Attempts tables | Global prune `DELETE` on every call: callers queue on the same row locks; `order_attempts` has no `created_at` index |
| F12 | Low | Advisory keys | All advisory keys share one int4 `hashtext` space (merchant id, `order_attempt:`, `links:`, `banner:`, `court_media:`) |
| F13 | Low | Seat and table capacity | AREA seats and table vs joined-table overlap are protected only by the advisory lock, not by a constraint |

Counts: Critical 0, High 1, Medium 7, Low 5.

A separate section lists preconditions for the multi-method checkout feature (P1 to P3).
They are not bugs in current code, but P1 becomes a High money-loss bug the moment a
booking can carry a second payment code.

## Findings

### F1 High: late payment after expiry reap is silently dropped

Where:
- `src/app/api/webhooks/[provider]/route.ts:193-210` (CANCELLED returns 200 before verification, only `console.warn`) and `:279-288` (conditional UPDATE loses, only `console.warn`).
- `reap_expired_bookings_for`, `supabase/migrations/20261115000600_manual_booking.sql:37-51`, called first by `create_booking` (`20261126000700_court_reschedule_guards.sql:118`), `reschedule_booking` (`:623`), `reschedule_booking_by_merchant` (`20261126001300_move_to_court.sql:197`), `cancel_booking_by_customer` (`20261116000200_customer_manage_booking.sql:264`).
- `src/app/api/cron/cancel-unpaid/route.ts:49-58` and `reap_expired_bookings` (`20261117000200_create_booking_voucher.sql:304`).

The QR expiry equals `bookings.expires_at` (rounded down, `midtrans.ts:51`, `xendit.ts:61`),
and every reaper cancels at exactly `expires_at <= now()`. Notification latency, and the
new 503 retry when the gateway status API still says PENDING, push the PAID update past
that instant.

Interleaving:
1. A: customer scans and pays at `expires_at - 5s`. Midtrans accepts.
2. Webhook W1 arrives at `expires_at - 2s`, `verifyMidtransPayment` still returns PENDING, route returns 503.
3. B: another customer books the same slot at `expires_at + 10s`. `create_booking` takes the merchant lock, `reap_expired_bookings_for` sets A to CANCELLED, B is inserted for the same slot.
4. Midtrans retries W2 a minute later. Route reads A as CANCELLED and returns 200 with a warning.

Impact: customer A paid into the merchant account, holds no booking, the slot now belongs
to B. The only trace is a log line; the dashboard shows "DP tidak dibayar". Funnel PAID
and invoice are never written. Probability per booking is low, but every expiring QR is
exposed and the 503 retry path widens the window from seconds to minutes.

Smallest fix:
1. Durable record: in the webhook, when the booking is CANCELLED, still run the gateway verification and, if verified PAID with the matching reference and amount, write `bookings.late_paid_at = now()` (new nullable column, service_role only) and show it in the booking panel as "Dibayar setelah dibatalkan, kembalikan dana". Same write in the `!updated?.length` branch.
2. Grace: make the reapers cancel PENDING rows that carry a `payment_reference` only at `expires_at <= now() - interval '5 minutes'`, and give `booking_holds_slot` the same grace for PENDING so availability and the exclusion constraint stay consistent. QR expiry stays at `expires_at`, so the grace only covers delivery lag.

### F2 Medium: merchant cancel leaves the QR payable

Where: `src/app/dashboard/bookings/actions.ts:46-57` (`.in("status", ["PENDING", "PAID", "CONFIRMED"])`).

Interleaving:
1. A: customer has the QR open (booking PENDING, `payment_url` set).
2. Merchant clicks Batal. Row becomes CANCELLED. Nothing is sent to the gateway.
3. Customer pays the still-valid QR. Webhook sees CANCELLED: F1 outcome.

Impact: same as F1, triggered by a normal UI action. Smallest fix: refuse merchant cancel
while `status = 'PENDING' and payment_url is not null and expires_at > now()` (message: wait
for expiry or ask the customer), or call the gateway cancel API first. The F1 durable record
covers whatever slips through.

### F3 Medium: table-order gateway link outlives the order

Where:
- `src/lib/orders/checkout.ts:67` `expiresInSeconds: Math.max(60, ...)`.
- `src/lib/payments/midtrans.ts:154` `Math.ceil(expiresInSeconds / 60)` (Snap expiry rounded up to the minute).
- `start_order_payment`, `20261130000300_table_order_engine.sql:347` (`v_expires := coalesce(v_order.expires_at, ...)`, no minimum remaining time).
- `expire_table_orders` (`:30-45`), `mark_order_paid_cashier` (`:447-459`), `settle_order_payment` (`:402-403`), `cancel_order_by_guest` (`:261-263`), `set_order_status` CANCELLED (`:221-223`), `switch_order_payment` (`:296-297`): all expire `order_payments` in the database only.

Interleavings:
- Expiry: order expires at T. Guest taps Bayar at T-20s. Gateway link lives to T+60s (Snap: up to T+119s). Any merchant call at T+5s runs `expire_table_orders`, order CANCELLED. Guest pays at T+30s, `settle_order_payment` returns DUPLICATE.
- Cashier: guest opens Snap (P1 PENDING). Waiter takes cash, `mark_order_paid_cashier` settles, P1 set EXPIRED in the DB only. Guest finishes Snap. Webhook settles P1, order already PAID, result DUPLICATE.
- Guest cancel: guest pays, then cancels before the webhook lands. Cancel passes (`payment_state = 'UNPAID'`), webhook gives DUPLICATE.

Impact: double charge or charge on a cancelled order. Recorded as DUPLICATE and surfaced
(`hasDuplicate`), so money is traceable, but refund is manual. Smallest fix: in
`start_order_payment` raise BK096 when `v_order.expires_at < now() + interval '2 minutes'`,
pass the floor (not ceil) minutes to Snap and drop the 60 s floor in `checkout.ts`; in the
cashier, cancel and switch paths, call the gateway expire API (Xendit
`POST /invoices/{id}/expire!`, Midtrans `POST /v2/{order_id}/expire`) for each PENDING
gateway payment, or at least ask the cashier to confirm when one was created in the last 30 minutes.

### F4 Medium: double "Bayar" creates two gateway checkouts

Where: `start_order_payment`, `20261130000300_table_order_engine.sql:331-353`; `src/lib/orders/checkout.ts:43-71`.

Interleaving:
1. A: `start_order_payment` inserts P1 (`checkout_url` null), commits, calls the gateway (1 to 3 s).
2. B: `start_order_payment` finds no live row because the reuse query requires `checkout_url is not null`, inserts P2, calls the gateway.
3. Both links are live until expiry. The guest pays one; paying the other later becomes DUPLICATE (F3).

Impact: two payable links for one order, attempt counter used twice. Smallest fix: in the
reuse query also match `p.checkout_url is null and p.created_at > now() - interval '30 seconds'`
and raise a new code (for example BK10x "Pembayaran sedang disiapkan") that the route maps to
409 retry, like the booking claim does. Add the code to `docs/ERROR-CODES.md`.

### F5 Medium: stuck booking claim in the pay route

Where: `src/app/api/pesanan/[token]/bayar/route.ts:68-95` (claim), `:107-115` (release only in `catch`);
`src/lib/payments/midtrans.ts:63` and `xendit.ts:69` (`fetch` without `AbortSignal.timeout`; only
`verify-payment.ts:63` has one).

Interleaving:
1. A claims: `payment_provider` set, `payment_url` null, `expires_at` shortened to now+15 min.
2. The gateway hangs; the function hits its platform time limit and is killed. `catch` never runs.
3. B (same customer, retry): claim matches 0 rows, re-read shows no `payment_url`, 409 "sedang disiapkan". Repeats until `expires_at`.
4. The booking is reaped. For an approved REQUEST, the customer loses a booking the merchant accepted.

Same root in `POST /api/bookings` (`route.ts:268`): a hung charge leaves a PENDING row without
QR that blocks the slot for 15 minutes.

Smallest fix: `signal: AbortSignal.timeout(15_000)` on both charge-creation fetches, and let
a stale claim be taken over: add `updated_at < now - 60 s` as an alternative to
`payment_provider is null` in the claim filter (`bookings_set_updated_at` already maintains it).

### F6 Medium: no lock_timeout on the merchant lock

Where: `pg_advisory_xact_lock(hashtext(<merchant>::text))` in `create_booking`
(`20261126000700_court_reschedule_guards.sql:114`), `reschedule_booking` (`:622`),
`reschedule_booking_by_merchant` (`20261126001300_move_to_court.sql:196`),
`cancel_booking_by_customer` (`20261116000200_customer_manage_booking.sql:263`),
and every table-order function (`20261130000300_table_order_engine.sql:107, 210, 255, 282, 319, 378, 447`).
No migration sets `lock_timeout` or `statement_timeout`.

Interleaving: a restaurant at dinner peak. 40 guests submit orders, the kitchen board moves
statuses, webhooks settle, and a promo drives bookings. Every one of these waits on the same
lock, and each holder also runs `expire_table_orders` or `reap_expired_bookings_for`. Waiters
hold a pooled PostgREST connection while they wait. Once the pool is full, requests for other
merchants also wait.

Impact: long tail latency and, at worst, cross-tenant stalls until `statement_timeout`
(role setting, not visible in the repo). Smallest fix: `alter function ... set lock_timeout = '3s'`
on each lock-taking RPC, map SQLSTATE `55P03` to 503 with a stable code ("Sedang ramai, coba
lagi"). Optional: table-order functions never read `bookings`, so they can use their own key
(`hashtext('orders:' || merchant)`); `invoice_counters` stays safe because it is row-locked.

### F7 Medium: rate limits pass under a parallel burst

Where: `check_booking_rate_limit` (`20260818095349_harden_booking_abuse.sql:59-90`),
`check_voucher_rate_limit` (`20261117000100_vouchers.sql:353-375`),
`check_event_rate_limit` (`20261125000400_events_rate_limit.sql:15-36`).

Interleaving (READ COMMITTED): A inserts its attempt (uncommitted). B inserts its attempt
(uncommitted). A counts and sees committed rows plus its own, not B's. B does the same. With
20 parallel requests most see a count at or below the limit.

Impact: booking limit 3 per 15 min per IP is bypassed by sending requests in parallel. Each
passing request can create a FULL/DEPOSIT PENDING booking (no per-phone limit for those
modes) and a gateway charge, so one client can hold many slots for 15 minutes. Voucher code
guessing gets the same multiplier. Smallest fix: first statement
`perform pg_advisory_xact_lock(hashtext('booking_attempt:' || p_ip_hash));` (the pattern
`check_table_order_rate_limit` already uses at `20261130000300:58`), same for vouchers and events.

### F8 Medium: booking creation is not idempotent

Where: `src/app/api/bookings/route.ts:176-199` and `create_booking` (no key parameter).
The client guard (`booking-flow.tsx:825`, `submitting`) does not cover a retry after a lost
response, a second tab, or a proxy retry.

Interleaving:
1. A: create_booking succeeds (staff "siapa saja", court "Mana saja", or AREA seats). Response is lost.
2. Customer taps again. B: same input. The engine picks the next free staff, court, table or seats, so no constraint fires.
3. Result: two bookings. For ON_SITE both are CONFIRMED (the default per-phone limit is 2, so the duplicate passes) and never expire. For FULL/DEPOSIT the first holds a slot for 15 minutes behind a QR the customer never saw.

In NONE mode B fails with 23P01 and the customer sees "slot sudah diambil" for their own booking.

Smallest fix: mirror table orders. Client sends `idempotencyKey` (UUID per form body), new
`create_booking` parameter `p_idempotency_key uuid default null`, new column with unique
`(merchant_id, idempotency_key)`, looked up right after the advisory lock and returned
unchanged when found.

### F9 Low: cron reap can deadlock with inline reap

Where: `src/app/api/cron/cancel-unpaid/route.ts:49-58` (multi-row UPDATE across all merchants,
no advisory lock, plan likely uses `bookings_pending_expiry_idx`, expiry order) versus
`reap_expired_bookings_for` (merchant index, start order) inside the RPCs listed in F1.

Interleaving: merchant M has expired PENDING rows X and Y. Cron locks Y then wants X. `create_booking`
for M (holding the merchant lock) locked X then wants Y. Deadlock; Postgres aborts one after 1 s.

Impact: one customer gets a 500 or the daily cron fails. Rare (cron is daily). Smallest fix:
make the cron call an RPC that loops over `select distinct merchant_id` of expired rows and
calls `reap_expired_bookings_for` under the merchant lock, or lock rows in id order
(`where id in (select id ... order by id for update)`) in both places.

### F10 Low: unguarded booking writes after a charge

Where: `src/app/api/bookings/route.ts:234-244` (`cancelPending` filters only id and merchant),
`src/lib/payments/charge-booking.ts:86-94` (`payment_url` write filters only id and merchant).

Interleaving: the pay route claims with 60 s left. The gateway call is slow. A reap cancels the
booking. `chargeBooking` still writes `payment_url` and the route answers `ok: true`, so the
customer sees a payable QR on a CANCELLED booking (F1 outcome if paid). `cancelPending` could
likewise overwrite a non-PENDING status. Smallest fix: add `.eq("status", "PENDING")` to both
writes and treat 0 rows as failure.

### F11 Low: global prune on every rate-limit call

Where: `check_event_rate_limit` (`20261125000400_events_rate_limit.sql:25`) and
`check_table_order_rate_limit` (`20261130000300_table_order_engine.sql:54`) delete all rows older
than one hour on every call. `order_attempts` has no `created_at` index
(`20261130000100_table_order_schema.sql:243-244`), so each order seq scans the table.

Impact: concurrent callers try to delete the same expired rows; the second blocks until the
first commits. `/api/events` is the highest-volume endpoint, so this is the hottest contention
point under traffic. Smallest fix: move the prune to the daily cron (it already prunes
`booking_attempts` and `voucher_attempts`), or prune with
`where id in (select id ... limit 200 for update skip locked)`; add
`create index on public.order_attempts (created_at)`.

### F12 Low: advisory keys share one hash space

Where: every `pg_advisory_xact_lock(hashtext(...))` (see F6 and `'banner:'`, `'links:'`,
`'court_media:'`, `'order_attempt:'`). A collision between a merchant key and another key
serializes unrelated work; with two keys taken in opposite order it could deadlock. Very
unlikely with 2^32 values. Fix when touching these functions: two-key form
`pg_advisory_xact_lock(<domain constant>, hashtext(...))`.

### F13 Low: capacity rules without a constraint

Where: AREA seats (`seats_in_use`, `20261120000200_seat_capacity.sql`) and cross-column table use
(`bookings_table_no_overlap` and `bookings_joined_table_no_overlap` each cover one column, so
table X as `table_id` in one booking and as `joined_table_id` in another is not rejected).
Today every writer holds the merchant lock, so this holds. A future writer that skips the lock
(for example a webhook-side "restore booking" for F1) would overbook silently. Fix: keep a
99_verify case that asserts every writer of `start_datetime`, `table_id`, `joined_table_id`,
`party_size` or a holding status takes the lock, and the concurrency test S3 below.

## Preconditions for multi-method checkout

- P1 (High once shipped): the booking webhook resolves the booking by the single column `bookings.payment_reference` (`route.ts:125-130`). Switching method overwrites it, so a payment on the old code returns "booking tidak ditemukan" with 200 and is lost. Use a `booking_payments` table like `order_payments` (one row per code, unique `reference`), and a `settle_booking_payment(payment_id, amount, ...)` RPC under the merchant lock with the ALREADY/DUPLICATE semantics of `settle_order_payment`.
- P2: when the customer switches method, expire the previous code at the gateway before (or right after) issuing the new one, and keep the old row PENDING until the gateway confirms, so a payment in flight still settles.
- P3: the PAID transition must stay a single conditional UPDATE (or a locked RPC) on the booking row, and the reapers must ignore bookings with any PENDING payment row inside the F1 grace.

## Verified OK

- `create_booking` takes the merchant advisory lock as its first statement, then reaps, then runs every check and the insert; it is VOLATILE, so each statement sees rows committed by the previous lock holder.
- `create_manual_booking` goes through `create_booking`, so it inherits the lock and the 50 per 24 h manual limit counted under it.
- `bookings_no_overlap` (NONE mode, per staff), `bookings_court_no_overlap`, `bookings_table_no_overlap`, `bookings_joined_table_no_overlap` include PENDING and REQUESTED regardless of expiry, so an unreaped expired row can never let a second booking in.
- Court, staff, table and seat selection happen after the lock and the reap; the exclusion constraints remain the last net.
- Voucher quota and per-phone limit (`evaluate_voucher`) are counted after the reap under the same lock, using the same `booking_holds_slot` rule as the constraint side.
- The quota trigger `bookings_enforce_quota` runs inside `create_booking`, the only insert path into `bookings`.
- `reschedule_booking`, `reschedule_booking_by_merchant`, `cancel_booking_by_customer`: lock, reap, `FOR UPDATE` on the row, then `move_booking_slot`, which excludes the moving row and rechecks capacity.
- `now()` is fixed at transaction start, before the lock wait; reap and `booking_holds_slot` use the same value, so a long wait only makes the check more conservative.
- Booking webhook: signature first, gateway re-verification of status, reference and amount, then a single `update ... where status = 'PENDING'`, so exactly one PAID transition; pending, expire or deny notifications after settlement are no-ops.
- Duplicate PAID webhooks only re-run notification (guarded by `notification_log`) and `record_paid_event` (`on conflict (booking_id, kind) do nothing`).
- Pay route claim is one conditional UPDATE (`payment_provider is null`, `payment_url is null`, `status = 'PENDING'`, `expires_at > now`), so two taps produce one charge; `paymentHoldUntil` only shortens.
- No gateway call runs inside a database transaction or while the advisory lock is held.
- `create_table_order`: idempotency key unique on `(merchant_id, idempotency_key)` and looked up under the lock; the 5 unpaid orders per table limit is counted under the lock.
- `settle_order_payment` is the only settlement path: lock, payment `FOR UPDATE`, order `FOR UPDATE`, amount check, ALREADY or DUPLICATE on repeat; DUPLICATE is persisted and surfaced as `hasDuplicate`.
- Cashier and gateway on the same order serialize on the lock; the loser gets BK096 or DUPLICATE, never a second PAID.
- `issue_booking_invoice` locks the booking row, unique `invoices_booking_key` blocks a second invoice, and the trigger wrapper isolates failures in a subtransaction, so PAID is never rolled back and the counter increment rolls back with it (no number gaps).
- `invoice_counters` and `order_counters` are always the last lock taken in every path (after the advisory lock and row locks), so they add waiting but no deadlock cycle.
- Indexes cover the hot queries: `bookings_pending_expiry_idx`, `bookings_requested_expiry_idx`, `bookings_merchant_status_start_idx`, `bookings_merchant_phone_idx`, `bookings_voucher_idx`, `bookings_merchant_created_idx`, `bookings_payment_reference_key`, `bookings_access_token_key`, `bookings_court_idx`, the GiST exclusion indexes, `orders_table_idx`, `orders_open_idx`, `order_payments_order_idx`, unique `order_payments.reference`.

## Concurrency test plan

Goal: a repeatable local check that the next feature (multi-method checkout) and the fixes
above can run before merge. It reuses the `db-test` Postgres that `npm run docker:test`
already starts (port 55432 on the host, migrations applied, `99_verify.sql` done).

### Setup

- Add `pg` and `@types/pg` as devDependencies (no runtime dependency).
- `supabase/tests/concurrency/seed.sql`: two merchants inserted through `auth.users` (same pattern as `99_verify.sql:29`), one ACTIVE payment connection each, services for every mode (NONE single staff, STUDIO with two staff, court service with two courts, AREA seats 10, TABLE mode with two tables, FULL, ON_SITE), one voucher with `quota = 3, per_phone_limit = 1`, one dining table with ordering on.
- `scripts/concurrency/run.mts` (run with `tsx`): applies the seed in one connection, then for each scenario opens N clients from a `pg.Pool({ max: N })`, releases them together on a shared promise (barrier), and each client runs `begin; set local role service_role;` (or `authenticated` plus `set local request.jwt.claim.sub = '<merchant>'`), the RPC, `commit`. It records per call: SQLSTATE, duration, returned ids. After each scenario it runs the invariant SQL and prints `PASS` or `FAIL <scenario>: <detail>`. Exit code 1 on any FAIL.
- Global assertions for every scenario: no SQLSTATE `40P01` (deadlock), no `55P03` unless the scenario expects it, every call finishes in under 5 s, and the error set is limited to the expected codes.

### Scenarios

| ID | Calls in parallel | Invariant |
| --- | --- | --- |
| S1 | 20 x `create_booking` same NONE slot | exactly 1 row holds the slot; 19 fail with `23P01` |
| S2 | 20 x `create_booking` same slot, STUDIO with 2 staff, no staff chosen | exactly 2 rows, distinct `staff_id`; others `BK002` |
| S3 | 20 x `create_booking` AREA, party 3, capacity 10 | `seats_in_use` for the slot is 9 or less; 3 succeed |
| S4 | 20 x `create_booking` TABLE mode, 2 tables | no table appears in two holding bookings via `table_id` or `joined_table_id` |
| S5 | 20 x `create_booking` court "Mana saja", 2 courts | exactly 2 rows, distinct `court_id`; others `BK072` |
| S6 | 20 x `create_booking` with the voucher, 20 distinct phones, distinct slots | holding bookings with the voucher number 3 or fewer; others `BK052` |
| S7 | 10 x `create_booking` with the voucher, same phone, distinct slots | 1 holding booking with the voucher; others `BK053` |
| S8 | 20 x `create_booking` STARTER merchant one under quota | `count_bookings_this_month` equals the quota at most |
| S9 | Expired PENDING row X; in parallel 10 x webhook-style `update bookings set status='PAID' where id=X and status='PENDING'` plus 10 x `create_booking` for X's slot | either X is PAID and no new booking holds the slot, or X is CANCELLED and exactly one new booking holds it; never both |
| S10 | 20 x the PAID conditional UPDATE on one PENDING booking | exactly 1 call reports 1 row; exactly 1 invoice row; one `invoice_counters` increment |
| S11 | 10 x `settle_order_payment` same payment plus 5 x `mark_order_paid_cashier` same order | order PAID once; exactly 1 `order_payments` row PAID, the rest DUPLICATE or BK096; exactly 1 invoice |
| S12 | 10 x `create_table_order` same idempotency key | 1 order row; all calls return the same `order_id` |
| S13 | 10 x `create_table_order` same table, distinct keys | unpaid orders on the table 5 or fewer; others `BK093` |
| S14 | 10 x `start_order_payment` same token (simulate no `checkout_url` yet) | after F4 fix: 1 PENDING GATEWAY row, others the new "sedang disiapkan" code |
| S15 | 50 x `settle_order_payment` across 50 orders of one merchant in parallel with 50 x booking PAID updates | invoice numbers unique per merchant and gap free (`max - min + 1 = count`) |
| S16 | Cron-style global UPDATE (F9) in parallel with 10 x `create_booking` for a merchant with 20 expired PENDING rows | no `40P01` (fails today, passes after F9 fix) |
| S17 | 30 x `check_booking_rate_limit` same IP | 3 return true (fails today, passes after F7 fix) |
| S18 | 200 x `create_booking` and `create_table_order` on one merchant | p99 under 5 s; with the F6 fix any wait above 3 s surfaces as `55P03`, never as a hang |
| S19 (multi-method) | Customer switches method while a webhook for the old code settles: `switch_booking_payment` in parallel with `settle_booking_payment(old)` | exactly one PAID transition on the booking; the other payment row ends EXPIRED or DUPLICATE; no settled payment row without a booking state change |
| S20 (multi-method) | 10 x switch method on one booking | at most one PENDING payment row per provider and method; attempt cap enforced |

S9 to S11 and S19 call the SQL the routes run (conditional UPDATE or RPC). The HTTP layer is
covered separately by the existing `handleX(deps)` unit seams.

### How to run (local, no CI)

1. `npm run docker:test > /tmp/dbtest.log 2>&1 &` and wait for the line "Selesai. Baris diawali FAIL" (the container keeps running and then listens on `localhost:55432`).
2. `grep -cE '\|[[:space:]]+FAIL' /tmp/dbtest.log` must be 0.
3. `DATABASE_URL=postgres://postgres:postgres@localhost:55432/postgres npx tsx scripts/concurrency/run.mts` (add `npm run test:concurrency` for this). The seed uses its own merchant ids, so it does not disturb rows left by `99_verify.sql`.
4. `npm run docker:down`.

Do not run two harnesses at once (they share the container name). Scenarios that document a
current bug (S16, S17, S14) start as `expected FAIL` entries and flip to required once the fix lands.

## Not checked

- Production role settings (`statement_timeout`, `lock_timeout`, `idle_in_transaction_session_timeout`) and PostgREST or Supavisor pool size: not in the repo, and production was out of scope.
- Gateway-side behavior: whether Midtrans or Xendit accept a payment a few seconds after the stated expiry, their retry schedule, and whether Xendit QR codes can be voided.
- `notification_log` and the reminders cron under concurrency.
- Client double-submit guards other than `booking-flow.tsx` and `menu-view.tsx`.
- Read RPC performance (`get_booked_ranges`, `get_court_availability`, `get_seat_availability`).
- Differences on the `fitur/keamanan` branch: this audit reads `origin/main` only.
- Nothing was executed: findings come from reading the SQL and route code.
