-- ===========================================================================
-- Kode bayar booking (P1 sampai P3), masa tenggang 5 menit (F1), reaper
-- berurutan id dengan skip locked (F9), dan tulisan setelah charge yang
-- dijaga status (F10). Audit: docs/superpowers/security/2026-12-02-checkout-concurrency-audit.md
--
-- Urutan kunci di semua fungsi: kunci merchant (bila diambil), baris booking
-- FOR UPDATE, lalu baris booking_payments. Tidak ada jalur yang mengunci
-- baris pembayaran sebelum bookingnya.
-- ===========================================================================

-- Satu baris per kode bayar yang pernah diterbitkan. merchant_id disalin RPC
-- dari bookingnya (bookings tidak punya unique (id, merchant_id) untuk FK gabungan).
create table public.booking_payments (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  provider public.payment_provider not null,
  method text not null check (method = any (public.payment_method_catalog())),
  reference text not null unique check (char_length(reference) <= 50),
  gateway_txn text,
  amount bigint not null check (amount > 0),
  status text not null default 'CREATING' check (status in
    ('CREATING', 'PENDING', 'SUPERSEDED', 'PAID', 'DUPLICATE', 'EXPIRED', 'FAILED')),
  -- Isi yang ditampilkan ke pelanggan (string QR, nomor VA, tautan). Tanpa rahasia.
  display jsonb,
  expires_at timestamptz not null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index booking_payments_booking_idx on public.booking_payments (booking_id, created_at desc);
create index booking_payments_open_idx on public.booking_payments (booking_id)
  where status in ('CREATING', 'PENDING', 'SUPERSEDED');
create trigger booking_payments_updated_at before update on public.booking_payments
  for each row execute function public.set_updated_at();

alter table public.booking_payments enable row level security;
revoke all on public.booking_payments from anon, authenticated;
-- Semua kolom kecuali gateway_txn. Tulis hanya lewat RPC service_role.
grant select (id, merchant_id, booking_id, provider, method, reference, amount, status, display,
  expires_at, paid_at, created_at, updated_at) on public.booking_payments to authenticated;
create policy booking_payments_read_own on public.booking_payments
  for select to authenticated using ((select auth.uid()) = merchant_id);

-- SELECT bookings untuk authenticated sudah tingkat tabel; tidak ada grant UPDATE.
alter table public.bookings
  add column payment_method text check (payment_method is null or payment_method = any (public.payment_method_catalog())),
  -- Uang masuk setelah booking batal atau sudah lunas: merchant wajib mengembalikan dana (F1).
  add column late_paid_at timestamptz;

-- ---------------------------------------------------------------------------
-- Masa tenggang: PENDING tetap menahan slot 5 menit setelah expires_at supaya
-- notifikasi yang telat masih menemukan bookingnya. QR tetap berakhir di expires_at.
-- ---------------------------------------------------------------------------
create or replace function public.booking_holds_slot(p_status public.booking_status, p_expires_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_status in ('PAID', 'CONFIRMED')
      or (p_status = 'PENDING' and p_expires_at > now() - interval '5 minutes')
      or (p_status = 'REQUESTED' and p_expires_at > now());
$$;
revoke execute on function public.booking_holds_slot(public.booking_status, timestamptz)
  from public, anon, authenticated;

-- Disalin dari 20261115000600. Baris dikunci berurutan id dengan skip locked
-- supaya reaper per merchant dan reaper cron tidak saling deadlock (F9).
create or replace function public.reap_expired_bookings_for(p_merchant_id uuid)
returns void
language sql
set search_path = ''
as $$
  with reaped as (
    update public.bookings b
    set status = 'CANCELLED',
        cancelled_at = now(),
        cancel_reason = case when b.status = 'REQUESTED'
          then 'Permintaan tidak dijawab dalam batas waktu'
          else 'DP tidak dibayar dalam batas waktu' end
    where b.id in (
      select x.id from public.bookings x
      where x.merchant_id = p_merchant_id
        and ((x.status = 'PENDING' and x.expires_at <= now() - interval '5 minutes')
          or (x.status = 'REQUESTED' and x.expires_at <= now()))
      order by x.id
      for update skip locked)
    returning b.id
  )
  update public.booking_payments p
  set status = 'EXPIRED'
  where p.booking_id in (select r.id from reaped r)
    and p.status in ('CREATING', 'PENDING', 'SUPERSEDED');
$$;
revoke execute on function public.reap_expired_bookings_for(uuid) from public, anon, authenticated;

-- Disalin dari 20261117000200; dipanggil /api/cron/cancel-unpaid.
create or replace function public.reap_expired_bookings()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with reaped as (
    update public.bookings b
    set status = 'CANCELLED',
        cancelled_at = now(),
        cancel_reason = case when b.status = 'REQUESTED'
          then 'Permintaan tidak dijawab dalam batas waktu'
          else 'DP tidak dibayar dalam batas waktu' end
    where b.id in (
      select x.id from public.bookings x
      where (x.status = 'PENDING' and x.expires_at <= now() - interval '5 minutes')
         or (x.status = 'REQUESTED' and x.expires_at <= now())
      order by x.id
      for update skip locked)
    returning b.id
  ), expired as (
    update public.booking_payments p
    set status = 'EXPIRED'
    where p.booking_id in (select r.id from reaped r)
      and p.status in ('CREATING', 'PENDING', 'SUPERSEDED')
  )
  select count(*)::integer into v_count from reaped;

  -- Sekalian buang jejak rate limit yang sudah tidak relevan, supaya tabelnya
  -- tidak tumbuh selamanya. Ambang 1 jam jauh di atas jendela 15 menit.
  delete from public.booking_attempts where created_at < now() - interval '1 hour';
  delete from public.voucher_attempts where created_at < now() - interval '1 hour';

  return v_count;
end;
$$;
revoke execute on function public.reap_expired_bookings() from public, anon, authenticated;
grant execute on function public.reap_expired_bookings() to service_role;

-- ---------------------------------------------------------------------------
-- start_booking_payment: menerbitkan baris CREATING (atau mengembalikan kode
-- PENDING metode yang sama). Panggilan gateway terjadi di luar transaksi ini.
-- ---------------------------------------------------------------------------
create function public.start_booking_payment(
  p_booking_id uuid,
  p_method text,
  p_provider public.payment_provider,
  p_hold_until timestamptz default null
)
returns table (payment_id uuid, reference text, status text, amount bigint, display jsonb,
  expires_at timestamptz, superseded jsonb)
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  v_merchant uuid;
  b public.bookings;
  s public.merchant_settings;
  l public.payment_method_limits;
  v_amount bigint;
  v_row public.booking_payments;
  v_attempts integer;
  v_superseded jsonb;
  v_expires timestamptz;
begin
  select x.merchant_id into v_merchant from public.bookings x where x.id = p_booking_id;
  if not found then
    raise exception 'booking_not_payable' using errcode = 'BK113';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_merchant::text));
  select * into b from public.bookings x where x.id = p_booking_id for update;
  if b.status <> 'PENDING' or b.expires_at < now() + interval '60 seconds' then
    raise exception 'booking_not_payable' using errcode = 'BK113';
  end if;

  select * into s from public.merchant_settings x where x.merchant_id = v_merchant;
  select * into l from public.payment_method_limits x where x.provider = p_provider and x.method = p_method;
  if l.method is null
     or not coalesce(p_method = any (s.payment_methods) and not (p_method = any (s.unavailable_methods)), false) then
    raise exception 'method_unavailable' using errcode = 'BK109';
  end if;

  v_amount := round(b.amount_due_now)::bigint;
  if v_amount is null or v_amount < l.min_amount or v_amount > l.max_amount then
    raise exception 'amount_out_of_range' using errcode = 'BK110';
  end if;

  -- Ketukan ganda: kode metode dan provider sama yang masih cukup lama dipakai ulang.
  select * into v_row from public.booking_payments x
  where x.booking_id = b.id and x.status = 'PENDING' and x.method = p_method and x.provider = p_provider
    and x.expires_at > now() + interval '60 seconds'
  order by x.created_at desc
  limit 1;
  if found then
    return query select v_row.id, v_row.reference, v_row.status, v_row.amount, v_row.display,
      v_row.expires_at, '[]'::jsonb;
    return;
  end if;

  if exists (select 1 from public.booking_payments x
             where x.booking_id = b.id and x.status = 'CREATING'
               and x.created_at > now() - interval '30 seconds') then
    raise exception 'payment_in_progress' using errcode = 'BK111';
  end if;
  -- Klaim yang lebih tua dari batas waktu fetch dianggap gagal (F5).
  update public.booking_payments x set status = 'FAILED'
  where x.booking_id = b.id and x.status = 'CREATING';

  select count(*)::integer into v_attempts from public.booking_payments x where x.booking_id = b.id;
  if v_attempts >= 20 then
    raise exception 'too_many_attempts' using errcode = 'BK112';
  end if;

  -- Kode lama tetap bisa dilunasi (P2); pemanggil membatalkannya di gateway.
  with old as (
    update public.booking_payments x set status = 'SUPERSEDED'
    where x.booking_id = b.id and x.status = 'PENDING'
    returning x.id, x.reference, x.method, x.provider, x.gateway_txn
  )
  select coalesce(jsonb_agg(jsonb_build_object('payment_id', o.id, 'reference', o.reference,
    'method', o.method, 'provider', o.provider, 'gateway_txn', o.gateway_txn)), '[]'::jsonb)
  into v_superseded from old o;

  v_expires := least(b.expires_at, p_hold_until);
  insert into public.booking_payments (merchant_id, booking_id, provider, method, reference, amount, status, expires_at)
  values (v_merchant, b.id, p_provider, p_method,
    'bkp_' || replace(b.id::text, '-', '') || '_' || (v_attempts + 1), v_amount, 'CREATING', v_expires)
  returning * into v_row;
  update public.bookings x set expires_at = v_expires where x.id = b.id;

  return query select v_row.id, v_row.reference, v_row.status, v_row.amount, v_row.display,
    v_row.expires_at, v_superseded;
end;
$$;

-- complete_booking_payment: gateway sukses. true hanya bila baris masih CREATING
-- dan booking masih PENDING (F10); selain itu baris CREATING jadi FAILED.
create function public.complete_booking_payment(p_payment_id uuid, p_display jsonb, p_txn text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking uuid;
  b public.bookings;
  p public.booking_payments;
begin
  select x.booking_id into v_booking from public.booking_payments x where x.id = p_payment_id;
  if not found then
    return false;
  end if;
  select * into b from public.bookings x where x.id = v_booking for update;
  select * into p from public.booking_payments x where x.id = p_payment_id for update;

  if p.status = 'CREATING' and b.status = 'PENDING' then
    update public.booking_payments x
    set status = 'PENDING', display = p_display, gateway_txn = coalesce(p_txn, x.gateway_txn)
    where x.id = p.id;
    -- payment_url tidak boleh null untuk booking PENDING yang sudah punya kode.
    update public.bookings x
    set payment_provider = p.provider,
        payment_reference = p.reference,
        payment_url = coalesce(nullif(p_display ->> 'qrString', ''), nullif(p_display ->> 'url', ''),
          'method:' || p.method)
    where x.id = b.id;
    return true;
  end if;

  update public.booking_payments x set status = 'FAILED' where x.id = p.id and x.status = 'CREATING';
  return false;
end;
$$;

-- fail_booking_payment: gateway gagal; CREATING jadi FAILED.
create function public.fail_booking_payment(p_payment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking uuid;
begin
  select x.booking_id into v_booking from public.booking_payments x where x.id = p_payment_id;
  if not found then
    return;
  end if;
  perform 1 from public.bookings x where x.id = v_booking for update;
  update public.booking_payments x set status = 'FAILED' where x.id = p_payment_id and x.status = 'CREATING';
end;
$$;

-- settle_booking_payment: dipanggil webhook setelah verifikasi ulang ke gateway.
-- Uang yang terverifikasi selalu dicatat, apa pun status baris dan bookingnya.
-- Hasil: PAID, ALREADY (baris ini sudah lunas), DUPLICATE (booking sudah lunas
-- lewat kode lain), LATE (booking sudah batal atau bukan PENDING).
create function public.settle_booking_payment(p_payment_id uuid, p_amount bigint, p_txn text default null)
returns text
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  v_merchant uuid;
  v_booking uuid;
  b public.bookings;
  p public.booking_payments;
begin
  select x.merchant_id, x.booking_id into v_merchant, v_booking
  from public.booking_payments x where x.id = p_payment_id;
  if not found then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_merchant::text));
  select * into b from public.bookings x where x.id = v_booking for update;
  select * into p from public.booking_payments x where x.id = p_payment_id for update;

  if p.status = 'PAID' then
    return 'ALREADY';
  end if;
  if p.status = 'DUPLICATE' then
    return 'DUPLICATE';
  end if;
  if p_amount is distinct from p.amount then
    raise exception 'amount_mismatch' using errcode = 'BK102';
  end if;

  if b.status = 'PENDING' then
    update public.booking_payments x
    set status = 'PAID', paid_at = now(), gateway_txn = coalesce(p_txn, x.gateway_txn)
    where x.id = p.id;
    update public.booking_payments x set status = 'EXPIRED'
    where x.booking_id = b.id and x.id <> p.id and x.status in ('CREATING', 'PENDING', 'SUPERSEDED');
    update public.bookings x
    set status = 'PAID', paid_at = now(), payment_method = p.method,
        payment_provider = p.provider, payment_reference = p.reference
    where x.id = b.id;
    return 'PAID';
  end if;

  update public.booking_payments x
  set status = 'DUPLICATE', paid_at = now(), gateway_txn = coalesce(p_txn, x.gateway_txn)
  where x.id = p.id;
  update public.bookings x set late_paid_at = now() where x.id = b.id;
  return case when b.status = 'PAID' then 'DUPLICATE' else 'LATE' end;
end;
$$;

revoke execute on function public.start_booking_payment(uuid, text, public.payment_provider, timestamptz)
  from public, anon, authenticated;
revoke execute on function public.complete_booking_payment(uuid, jsonb, text) from public, anon, authenticated;
revoke execute on function public.fail_booking_payment(uuid) from public, anon, authenticated;
revoke execute on function public.settle_booking_payment(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.start_booking_payment(uuid, text, public.payment_provider, timestamptz) to service_role;
grant execute on function public.complete_booking_payment(uuid, jsonb, text) to service_role;
grant execute on function public.fail_booking_payment(uuid) to service_role;
grant execute on function public.settle_booking_payment(uuid, bigint, text) to service_role;

-- Backfill: kode QRIS yang sedang berjalan dari alur lama tetap bisa dilunasi.
insert into public.booking_payments (merchant_id, booking_id, provider, method, reference, amount, status,
  display, expires_at)
select b.merchant_id, b.id, b.payment_provider, 'qris', b.payment_reference, round(b.amount_due_now)::bigint,
  'PENDING', case when b.payment_url is not null then jsonb_build_object('qrString', b.payment_url) end, b.expires_at
from public.bookings b
where b.status = 'PENDING'
  and b.payment_reference is not null
  and b.payment_provider is not null
  and char_length(b.payment_reference) <= 50
  and round(b.amount_due_now) > 0
on conflict (reference) do nothing;

notify pgrst, 'reload schema';
