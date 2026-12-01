-- ===========================================================================
-- Pengerasan konkurensi checkout. Audit:
-- docs/superpowers/security/2026-12-02-checkout-concurrency-audit.md
--
-- F7  Batas laju booking, voucher, dan kejadian mengambil kunci per ip sebagai
--     pernyataan pertama, jadi permintaan paralel dihitung berurutan.
-- F11 check_event_rate_limit dan check_table_order_rate_limit tidak lagi
--     memangkas seluruh tabel di setiap panggilan; pemangkasan pindah ke
--     reap_expired_bookings() yang dipanggil cron harian. Indeks
--     order_attempts (created_at) untuk pemangkasan itu.
-- F3  start_order_payment menolak (BK096) bila sisa waktu pesanan kurang dari
--     2 menit, supaya link gateway tidak hidup lebih lama dari pesanannya.
-- F4  start_order_payment menolak ketukan kedua (BK111) selama baris PENDING
--     provider sama belum punya checkout_url dan lebih muda dari 30 detik.
-- F6  Setiap fungsi public yang memanggil pg_advisory_xact_lock mendapat
--     lock_timeout 3 detik (SQLSTATE 55P03, dipetakan ke 503 BUSY). Diterapkan
--     di akhir lewat pg_proc supaya tidak ada yang terlewat; 99_verify bagian
--     101 menjaga fungsi baru di masa depan.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- F7: batas laju booking (badan dari 20260818095349_harden_booking_abuse.sql)
-- ---------------------------------------------------------------------------
create or replace function public.check_booking_rate_limit(
  p_ip_hash text,
  p_merchant_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  v_window constant interval := interval '15 minutes';
  v_max constant integer := 3;
  v_recent integer;
begin
  -- Permintaan paralel dari ip yang sama menunggu di sini, jadi hitungan di
  -- bawah selalu melihat percobaan yang sudah commit. ip_hash null: no-op.
  perform pg_advisory_xact_lock(hashtext('check_booking_rate_limit:' || p_ip_hash));

  -- Tanpa identitas pemanggil, rate limit tidak bisa ditegakkan. Membiarkan
  -- lewat lebih aman daripada memblokir semua orang kalau header proxy
  -- hilang, tapi kasus ini dicatat supaya terlihat kalau sering terjadi.
  if p_ip_hash is null or p_ip_hash = '' then
    raise warning 'check_booking_rate_limit dipanggil tanpa ip_hash';
    return true;
  end if;

  insert into public.booking_attempts (ip_hash, merchant_id)
  values (p_ip_hash, p_merchant_id);

  select count(*) into v_recent
  from public.booking_attempts
  where ip_hash = p_ip_hash
    and merchant_id = p_merchant_id
    and created_at > now() - v_window;

  return v_recent <= v_max;
end;
$$;

-- ---------------------------------------------------------------------------
-- F7: batas laju voucher (badan dari 20261117000100_vouchers.sql)
-- ---------------------------------------------------------------------------
create or replace function public.check_voucher_rate_limit(p_ip_hash text, p_merchant_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  v_recent integer;
begin
  perform pg_advisory_xact_lock(hashtext('check_voucher_rate_limit:' || p_ip_hash));

  -- Jejak lama ip ini dibuang di sini, jadi tabelnya tidak tumbuh untuk ip yang kembali.
  delete from public.voucher_attempts
  where ip_hash = p_ip_hash and created_at < now() - interval '1 hour';

  insert into public.voucher_attempts (ip_hash, merchant_id) values (p_ip_hash, p_merchant_id);

  select count(*) into v_recent
  from public.voucher_attempts
  where ip_hash = p_ip_hash
    and merchant_id = p_merchant_id
    and created_at > now() - interval '15 minutes';

  return v_recent <= 10;
end;
$$;

-- ---------------------------------------------------------------------------
-- F7 + F11: batas laju kejadian (badan dari 20261125000400_events_rate_limit.sql)
-- ---------------------------------------------------------------------------
create or replace function public.check_event_rate_limit(p_ip_hash text, p_merchant_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  v_recent integer;
begin
  perform pg_advisory_xact_lock(hashtext('check_event_rate_limit:' || p_ip_hash));

  insert into public.event_attempts (ip_hash, merchant_id) values (p_ip_hash, p_merchant_id);

  select count(*) into v_recent
  from public.event_attempts
  where ip_hash = p_ip_hash
    and merchant_id = p_merchant_id
    and created_at > now() - interval '1 minute';

  return v_recent <= 120;
end;
$$;

-- ---------------------------------------------------------------------------
-- F11: batas laju pesanan meja (badan dari 20261130000300_table_order_engine.sql)
-- ---------------------------------------------------------------------------
create or replace function public.check_table_order_rate_limit(p_ip_hash text, p_merchant_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
begin
  if coalesce(p_ip_hash, '') = '' then
    return true;
  end if;
  perform pg_advisory_xact_lock(hashtext('order_attempt:' || p_ip_hash));
  -- Satu restoran berbagi satu IP wifi, jadi batasnya longgar.
  if (select count(*) from public.order_attempts
      where ip_hash = p_ip_hash and created_at > now() - interval '10 minutes') >= 60 then
    return false;
  end if;
  insert into public.order_attempts (ip_hash, merchant_id) values (p_ip_hash, p_merchant_id);
  return true;
end;
$$;

create index order_attempts_created_idx on public.order_attempts (created_at);

-- ---------------------------------------------------------------------------
-- F11: pemangkasan jejak batas laju di cron harian
-- (badan dari 20261204000200_booking_payments.sql)
-- ---------------------------------------------------------------------------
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
  -- tidak tumbuh selamanya. Ambang 1 jam jauh di atas jendela terpanjang (15 menit).
  delete from public.booking_attempts where created_at < now() - interval '1 hour';
  delete from public.voucher_attempts where created_at < now() - interval '1 hour';
  delete from public.event_attempts where created_at < now() - interval '1 hour';
  delete from public.order_attempts where created_at < now() - interval '1 hour';

  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- F3 + F4: start_order_payment (badan dari 20261130000300_table_order_engine.sql)
-- ---------------------------------------------------------------------------
create or replace function public.start_order_payment(p_token text, p_provider public.payment_provider)
returns table (payment_id uuid, reference text, amount bigint, checkout_url text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
#variable_conflict use_column
declare
  v_merchant uuid;
  v_order record;
  v_live record;
  v_attempt integer;
  v_expires timestamptz;
begin
  select o.merchant_id into v_merchant from public.orders o where o.access_token = p_token;
  if not found then
    raise exception 'order_not_found' using errcode = 'BK099';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_merchant::text));
  perform public.expire_table_orders(v_merchant);
  select * into v_order from public.orders o where o.access_token = p_token for update;
  -- Sisa kurang dari 2 menit: link gateway baru akan hidup lebih lama dari pesanannya (F3).
  if v_order.payment_state <> 'UNPAID' or v_order.status in ('COMPLETED', 'CANCELLED')
     or v_order.expires_at < now() + interval '2 minutes' then
    raise exception 'invalid_transition' using errcode = 'BK096';
  end if;
  if not exists (select 1 from public.merchant_settings s where s.merchant_id = v_merchant and s.order_pay_online)
     or not exists (select 1 from public.payment_connections c
                    where c.merchant_id = v_merchant and c.provider = p_provider and c.status = 'ACTIVE') then
    raise exception 'payment_method_unavailable' using errcode = 'BK094';
  end if;

  select p.id, p.reference, p.amount, p.checkout_url, p.expires_at into v_live
    from public.order_payments p
   where p.order_id = v_order.id and p.status = 'PENDING' and p.provider = p_provider
     and p.checkout_url is not null and p.expires_at > now() + interval '1 minute'
   order by p.created_at desc limit 1;
  if found then
    return query select v_live.id, v_live.reference, v_live.amount, v_live.checkout_url, v_live.expires_at;
    return;
  end if;

  -- Ketukan ganda (F4): panggilan gateway lain sedang berjalan. Yang lebih tua dari 30 detik dianggap gagal.
  if exists (select 1 from public.order_payments p
              where p.order_id = v_order.id and p.status = 'PENDING' and p.provider = p_provider
                and p.checkout_url is null and p.created_at > now() - interval '30 seconds') then
    raise exception 'payment_in_progress' using errcode = 'BK111';
  end if;

  select count(*) + 1 into v_attempt from public.order_payments p
   where p.order_id = v_order.id and p.source = 'GATEWAY';
  -- Batas percobaan supaya satu pesanan tidak bisa membanjiri gateway merchant.
  if v_attempt > 20 then
    raise exception 'too_many_payment_attempts' using errcode = 'BK093';
  end if;
  v_expires := coalesce(v_order.expires_at, now() + interval '30 minutes');

  return query
    insert into public.order_payments as p (merchant_id, order_id, source, provider, reference, amount, expires_at)
    values (v_merchant, v_order.id, 'GATEWAY', p_provider,
      'ord_' || replace(v_order.id::text, '-', '') || '_' || v_attempt, v_order.total, v_expires)
    returning p.id, p.reference, p.amount, p.checkout_url, p.expires_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- F6: lock_timeout 3 detik untuk setiap fungsi public yang mengambil advisory
-- lock, termasuk kunci bukan-merchant (banner, tautan). Daftar fungsinya
-- dicetak sebagai NOTICE di log migration.
-- ---------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prosrc like '%pg_advisory_xact_lock%'
       and not ('lock_timeout=3s' = any (coalesce(p.proconfig, '{}')))
     order by 1
  loop
    raise notice 'lock_timeout 3s: %', f;
    execute format('alter function %s set lock_timeout = %L', f, '3s');
  end loop;
end $$;

notify pgrst, 'reload schema';
