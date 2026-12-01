-- Penjaga jendela deploy (DECISIONS #48).
-- 1. start_booking_payment: booking yang kodenya dibuat aplikasi lama (hanya di
--    bookings.payment_reference, tanpa baris booking_payments) dicatat sebagai
--    baris qris sebelum kode baru dibuat, supaya kode lama tetap bisa dilunasi.
--    Badan dari 20261204000700_qris_fallback.sql.
-- 2. settle_booking_payment: baris yang bookingnya sudah dilunasi webhook lama
--    lewat referensi yang sama menjadi PAID dan menjawab ALREADY, bukan
--    DUPLICATE dengan late_paid_at. Badan dari 20261204000200_booking_payments.sql.
create or replace function public.start_booking_payment(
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

  -- Jendela deploy: kode QRIS dari aplikasi lama hanya ada di bookings.payment_reference.
  -- Dicatat dulu sebagai baris supaya penggantian di bawah menjadikannya SUPERSEDED
  -- (tetap bisa dilunasi) dan webhook baru menemukannya lewat referensi.
  if b.payment_reference is not null and b.payment_provider is not null
     and char_length(b.payment_reference) <= 50 and round(b.amount_due_now) > 0 then
    insert into public.booking_payments (merchant_id, booking_id, provider, method, reference, amount, status,
      display, expires_at)
    values (v_merchant, b.id, b.payment_provider, 'qris', b.payment_reference, round(b.amount_due_now)::bigint,
      case when b.expires_at > now() then 'PENDING' else 'EXPIRED' end,
      case when b.payment_url is not null then jsonb_build_object('qrString', b.payment_url) end, b.expires_at)
    on conflict on constraint booking_payments_reference_key do nothing;
  end if;

  select * into s from public.merchant_settings x where x.merchant_id = v_merchant;
  select * into l from public.payment_method_limits x where x.provider = p_provider and x.method = p_method;
  v_amount := round(b.amount_due_now)::bigint;
  -- Aturan ini WAJIB identik dengan availableMethods() di src/lib/payments/methods.ts:
  -- metode aktif dan tidak ditandai tidak tersedia, ATAU jaring pengaman qris
  -- bila tidak ada metode aktif lain yang punya batas untuk provider ini dengan
  -- nominal dalam rentang. Baris limits (BK109) dan rentang (BK110) tetap berlaku untuk qris.
  if l.method is null
     or not (
       coalesce(p_method = any (s.payment_methods) and not (p_method = any (s.unavailable_methods)), false)
       or (p_method = 'qris' and not exists (
         select 1 from public.payment_method_limits y
         where y.provider = p_provider
           and y.method = any (coalesce(s.payment_methods, '{}'))
           and not (y.method = any (coalesce(s.unavailable_methods, '{}')))
           and v_amount between y.min_amount and y.max_amount))
     ) then
    raise exception 'method_unavailable' using errcode = 'BK109';
  end if;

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

revoke execute on function public.start_booking_payment(uuid, text, public.payment_provider, timestamptz)
  from public, anon, authenticated;
grant execute on function public.start_booking_payment(uuid, text, public.payment_provider, timestamptz) to service_role;

create or replace function public.settle_booking_payment(p_payment_id uuid, p_amount bigint, p_txn text default null)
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

  -- Jendela deploy: webhook lama sudah melunasi booking lewat kode ini, barisnya
  -- masih PENDING. Notifikasi ulang gateway bukan pembayaran kedua.
  if b.status in ('PAID', 'CONFIRMED') and b.payment_reference = p.reference then
    update public.booking_payments x
    set status = 'PAID', paid_at = coalesce(b.paid_at, now()), gateway_txn = coalesce(p_txn, x.gateway_txn)
    where x.id = p.id;
    return 'ALREADY';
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

revoke execute on function public.settle_booking_payment(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.settle_booking_payment(uuid, bigint, text) to service_role;

notify pgrst, 'reload schema';
