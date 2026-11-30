-- Analitik: kartu ringkasan dan grafik uang. Definisi metrik mengikuti spek
-- docs/superpowers/specs/2026-12-01-analitik-sunkist-design.md bagian "Isi
-- halaman dan definisi metrik". Semua periode [p_from, p_to); hari, minggu
-- (mulai Senin), dan bulan dihitung di Asia/Jakarta. RPC tidak memeriksa tier:
-- yang dikembalikan hanya data merchant yang login (auth.uid()).

-- ---------------------------------------------------------------------------
-- Indeks waktu terima uang. bookings_merchant_paid_idx hanya untuk status
-- PAID, padahal booking CONFIRMED (sisa DP lunas tidak mengubah status) dan
-- CANCELLED setelah dibayar tetap dihitung uang masuk.
-- (merchant_id, created_at) sudah ada: bookings_merchant_created_idx.
-- ---------------------------------------------------------------------------
create index bookings_merchant_paid_at_idx on public.bookings (merchant_id, paid_at)
  where paid_at is not null;
create index bookings_merchant_paid_on_site_idx on public.bookings (merchant_id, paid_on_site_at)
  where paid_on_site_at is not null;
create index orders_merchant_paid_idx on public.orders (merchant_id, paid_at)
  where paid_at is not null;

-- ---------------------------------------------------------------------------
-- Helper internal (tanpa grant).
-- ---------------------------------------------------------------------------

-- Rentang wajib terisi, maju, dan paling lama 400 hari (preset terpanjang 365).
create function public.analytics_window(p_from timestamptz, p_to timestamptz)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then
    raise exception 'Rentang analitik tidak valid' using errcode = 'BK105';
  end if;
end;
$$;

-- Cermin cancelCategory di src/lib/analytics/cancel.ts; ubah keduanya bersama.
-- Kode Inggris berasal dari pesanan meja, teks Indonesia dari booking.
create function public.analytics_cancel_category(p_reason text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case p_reason
    when 'PAYMENT_EXPIRED' then 'PAYMENT_EXPIRED'
    when 'DP tidak dibayar dalam batas waktu' then 'PAYMENT_EXPIRED'
    when 'CUSTOMER' then 'CUSTOMER'
    when 'Dibatalkan pelanggan' then 'CUSTOMER'
    when 'MERCHANT' then 'MERCHANT'
    when 'Dibatalkan oleh merchant' then 'MERCHANT'
    when 'Permintaan ditolak merchant' then 'REQUEST_REJECTED'
    when 'Permintaan tidak dijawab dalam batas waktu' then 'REQUEST_EXPIRED'
    else 'OTHER'
  end;
$$;

-- Angka kartu ringkasan untuk satu rentang (dipakai periode ini, periode
-- sebelumnya, dan 12 irisan sparkline). Uang masuk menurut waktu terima,
-- termasuk booking yang dibatalkan setelah dibayar (refund tidak dimodelkan).
create function public.analytics_period_totals(
  p_merchant uuid, p_from timestamptz, p_to timestamptz, p_service_id uuid
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with b as (
    select b.amount_due_now, b.amount_due_on_site, b.status, b.created_at, b.customer_whatsapp,
           b.attended_at, b.no_show_at,
           (b.paid_at >= p_from and b.paid_at < p_to) as paid_in,
           (b.paid_on_site_at >= p_from and b.paid_on_site_at < p_to) as site_in,
           (b.created_at >= p_from and b.created_at < p_to) as created_in,
           (b.start_datetime >= p_from and b.start_datetime < p_to) as start_in
    from public.bookings b
    where b.merchant_id = p_merchant
      and (p_service_id is null or b.service_id = p_service_id)
      and ((b.paid_at >= p_from and b.paid_at < p_to)
        or (b.paid_on_site_at >= p_from and b.paid_on_site_at < p_to)
        or (b.created_at >= p_from and b.created_at < p_to)
        or (b.start_datetime >= p_from and b.start_datetime < p_to))
  ), t as (
    select
      coalesce(sum(b.amount_due_now) filter (where b.paid_in), 0)
        + coalesce(sum(b.amount_due_on_site) filter (where b.site_in), 0) as revenue_bookings,
      count(*) filter (where b.paid_in or b.site_in) as paid_bookings,
      count(*) filter (where b.created_in) as created,
      count(*) filter (where b.created_in and b.status in ('PAID', 'CONFIRMED')) as confirmed,
      count(*) filter (where b.start_in and (b.attended_at is not null or b.no_show_at is not null)) as marked,
      count(*) filter (where b.start_in and b.no_show_at is not null) as no_show,
      count(*) filter (where b.created_in and b.status = 'CANCELLED') as cancelled,
      -- Nomor sudah dinormalisasi saat ditulis; booking lebih awal dari layanan apa pun.
      count(*) filter (where b.created_in and b.status in ('PAID', 'CONFIRMED') and exists (
        select 1 from public.bookings e
        where e.merchant_id = p_merchant and e.customer_whatsapp = b.customer_whatsapp
          and e.status in ('PAID', 'CONFIRMED') and e.created_at < b.created_at)) as returning_n
    from b
  ), o as (
    -- Pesanan meja tidak punya layanan, jadi nol saat saringan layanan aktif.
    select coalesce(sum(o.total), 0) as orders
    from public.orders o
    where p_service_id is null and o.merchant_id = p_merchant and o.payment_state = 'PAID'
      and o.paid_at >= p_from and o.paid_at < p_to
  )
  select jsonb_build_object(
    'revenue', (t.revenue_bookings + o.orders)::bigint,
    'revenue_bookings', t.revenue_bookings::bigint,
    'paid_bookings', t.paid_bookings,
    'created', t.created,
    'confirmed', t.confirmed,
    'marked', t.marked,
    'no_show', t.no_show,
    'cancelled', t.cancelled,
    'returning', t.returning_n)
  from t, o;
$$;

-- Ukuran saat ini, bukan per periode. owed = sisa di tempat yang jadwalnya
-- sudah lewat dan belum ditagih (paid_on_site_at satu-satunya tanda lunas);
-- dp_held = DP sudah masuk (PAID), sisa di tempat untuk jadwal yang akan datang.
create function public.analytics_owed(p_merchant uuid, p_service_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'owed', coalesce(sum(b.amount_due_on_site) filter (where b.start_datetime < now() and b.no_show_at is null), 0)::bigint,
    'owed_count', count(*) filter (where b.start_datetime < now() and b.no_show_at is null),
    'dp_held', coalesce(sum(b.amount_due_on_site) filter (where b.status = 'PAID' and b.start_datetime >= now()), 0)::bigint)
  from public.bookings b
  where b.merchant_id = p_merchant
    and (p_service_id is null or b.service_id = p_service_id)
    and b.status in ('PAID', 'CONFIRMED')
    and b.amount_due_on_site > 0
    and b.paid_on_site_at is null;
$$;

revoke execute on function
  public.analytics_window(timestamptz, timestamptz),
  public.analytics_cancel_category(text),
  public.analytics_period_totals(uuid, timestamptz, timestamptz, uuid),
  public.analytics_owed(uuid, uuid)
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- analytics_overview: enam kartu ringkasan.
-- {"current": T, "previous": T, "spark": {"revenue", "confirmed", "no_show", "cancelled"}}
-- previous = [p_from - (p_to - p_from), p_from); owed di sana null karena
-- ukuran saat ini. spark = 12 irisan sama panjang dari periode ini.
-- ---------------------------------------------------------------------------
create function public.analytics_overview(
  p_from timestamptz default null, p_to timestamptz default null, p_service_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := (select auth.uid());
  v_len interval;
  v_spark jsonb;
begin
  perform public.analytics_window(p_from, p_to);
  v_len := p_to - p_from;

  with s as (
    select i, public.analytics_period_totals(v_merchant,
                p_from + v_len * i / 12,
                case when i = 11 then p_to else p_from + v_len * (i + 1) / 12 end,
                p_service_id) as t
    from generate_series(0, 11) i
  )
  select jsonb_build_object(
    'revenue', jsonb_agg(s.t -> 'revenue' order by s.i),
    'confirmed', jsonb_agg(s.t -> 'confirmed' order by s.i),
    'no_show', jsonb_agg(s.t -> 'no_show' order by s.i),
    'cancelled', jsonb_agg(s.t -> 'cancelled' order by s.i))
  into v_spark
  from s;

  return jsonb_build_object(
    'current', public.analytics_period_totals(v_merchant, p_from, p_to, p_service_id)
      || (public.analytics_owed(v_merchant, p_service_id) - 'dp_held'),
    'previous', public.analytics_period_totals(v_merchant, p_from - v_len, p_from, p_service_id)
      || '{"owed": null, "owed_count": null}'::jsonb,
    'spark', v_spark);
end;
$$;

-- ---------------------------------------------------------------------------
-- analytics_revenue: uang masuk per ember plus cara bayar.
-- {"buckets": [{"start", "online", "deposit", "on_site", "orders", "previous"}],
--  "methods": {"gateway", "cash", "qris_cashier", "transfer", "other"},
--  "owed", "owed_count", "dp_held"}
-- Deret ember lengkap walau kosong. previous = total ember yang sama satu
-- periode sebelumnya (uang dari periode sebelumnya digeser p_to - p_from).
-- ---------------------------------------------------------------------------
create function public.analytics_revenue(
  p_from timestamptz default null, p_to timestamptz default null,
  p_bucket text default null, p_service_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := (select auth.uid());
  v_bucket text := coalesce(p_bucket, 'day');
  v_len interval;
  v_buckets jsonb;
  v_methods jsonb;
begin
  perform public.analytics_window(p_from, p_to);
  if v_bucket not in ('day', 'week', 'month') then
    raise exception 'Rentang analitik tidak valid' using errcode = 'BK105';
  end if;
  v_len := p_to - p_from;

  with ev as (
    -- Bagian online: FULL = QRIS online, selain itu DP (DEPOSIT, REQUEST ber-DP).
    select b.paid_at as ts, case when b.payment_mode = 'FULL' then 'online' else 'deposit' end as kind,
           b.amount_due_now as amount
    from public.bookings b
    where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
      and b.paid_at >= p_from - v_len and b.paid_at < p_to
    union all
    select b.paid_on_site_at, 'on_site', b.amount_due_on_site
    from public.bookings b
    where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
      and b.paid_on_site_at >= p_from - v_len and b.paid_on_site_at < p_to
    union all
    select o.paid_at, 'orders', o.total
    from public.orders o
    where p_service_id is null and o.merchant_id = v_merchant and o.payment_state = 'PAID'
      and o.paid_at >= p_from - v_len and o.paid_at < p_to
  ), tagged as (
    select date_trunc(v_bucket, (case when ev.ts >= p_from then ev.ts else ev.ts + v_len end) at time zone 'Asia/Jakarta') as bucket,
           case when ev.ts >= p_from then ev.kind else 'previous' end as kind,
           ev.amount
    from ev
  ), series as (
    select generate_series(
      date_trunc(v_bucket, p_from at time zone 'Asia/Jakarta'),
      (p_to at time zone 'Asia/Jakarta') - interval '1 microsecond',
      ('1 ' || v_bucket)::interval) as bucket
  ), agg as (
    select s.bucket,
           coalesce(sum(t.amount) filter (where t.kind = 'online'), 0)::bigint as online,
           coalesce(sum(t.amount) filter (where t.kind = 'deposit'), 0)::bigint as deposit,
           coalesce(sum(t.amount) filter (where t.kind = 'on_site'), 0)::bigint as on_site,
           coalesce(sum(t.amount) filter (where t.kind = 'orders'), 0)::bigint as orders,
           coalesce(sum(t.amount) filter (where t.kind = 'previous'), 0)::bigint as previous
    from series s
    left join tagged t on t.bucket = s.bucket
    group by s.bucket
  )
  select jsonb_agg(jsonb_build_object(
    'start', to_char(a.bucket, 'YYYY-MM-DD'),
    'online', a.online, 'deposit', a.deposit, 'on_site', a.on_site,
    'orders', a.orders, 'previous', a.previous) order by a.bucket)
  into v_buckets
  from agg a;

  -- Cara bayar periode ini. Bagian pesanan meja dari order_payments lunas
  -- (jumlahnya = orders.total; DUPLICATE dikembalikan manual, tidak dihitung).
  select jsonb_build_object(
    'gateway', coalesce(sum(x.amount) filter (where x.m = 'gateway'), 0)::bigint,
    'cash', coalesce(sum(x.amount) filter (where x.m = 'cash'), 0)::bigint,
    'qris_cashier', coalesce(sum(x.amount) filter (where x.m = 'qris_cashier'), 0)::bigint,
    'transfer', coalesce(sum(x.amount) filter (where x.m = 'transfer'), 0)::bigint,
    'other', coalesce(sum(x.amount) filter (where x.m = 'other'), 0)::bigint)
  into v_methods
  from (
    select 'gateway' as m, b.amount_due_now as amount
    from public.bookings b
    where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
      and b.paid_at >= p_from and b.paid_at < p_to
    union all
    select case b.paid_on_site_method
             when 'CASH' then 'cash' when 'QRIS' then 'qris_cashier' when 'TRANSFER' then 'transfer'
             else 'other' end,
           b.amount_due_on_site
    from public.bookings b
    where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
      and b.paid_on_site_at >= p_from and b.paid_on_site_at < p_to
    union all
    select case when p.source = 'GATEWAY' then 'gateway'
                when p.channel = 'TUNAI' then 'cash'
                when p.channel = 'QRIS_KASIR' then 'qris_cashier'
                when p.channel = 'TRANSFER' then 'transfer'
                else 'other' end,
           p.amount
    from public.order_payments p
    where p_service_id is null and p.merchant_id = v_merchant and p.status = 'PAID'
      and p.paid_at >= p_from and p.paid_at < p_to
  ) x;

  return jsonb_build_object('buckets', coalesce(v_buckets, '[]'::jsonb), 'methods', v_methods)
    || public.analytics_owed(v_merchant, p_service_id);
end;
$$;

revoke execute on function
  public.analytics_overview(timestamptz, timestamptz, uuid),
  public.analytics_revenue(timestamptz, timestamptz, text, uuid)
from public, anon, authenticated;
grant execute on function
  public.analytics_overview(timestamptz, timestamptz, uuid),
  public.analytics_revenue(timestamptz, timestamptz, text, uuid)
to authenticated;

notify pgrst, 'reload schema';
