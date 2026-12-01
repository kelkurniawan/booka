-- Kartu "Uang masuk" memuat pesanan meja, jadi ambang sampel tren perlu jumlah
-- pesanan lunas juga: paid_orders = pesanan meja PAID dengan paid_at dalam
-- rentang (0 saat saringan layanan aktif). Badan disalin dari
-- 20261202000100_analytics_overview_revenue.sql; hanya menambah paid_orders.
-- create or replace mempertahankan hak akses; revoke diulang supaya pasti.

create or replace function public.analytics_period_totals(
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
    select coalesce(sum(o.total), 0) as orders, count(*) as paid_orders
    from public.orders o
    where p_service_id is null and o.merchant_id = p_merchant and o.payment_state = 'PAID'
      and o.paid_at >= p_from and o.paid_at < p_to
  )
  select jsonb_build_object(
    'revenue', (t.revenue_bookings + o.orders)::bigint,
    'revenue_bookings', t.revenue_bookings::bigint,
    'paid_bookings', t.paid_bookings,
    'paid_orders', o.paid_orders,
    'created', t.created,
    'confirmed', t.confirmed,
    'marked', t.marked,
    'no_show', t.no_show,
    'cancelled', t.cancelled,
    'returning', t.returning_n)
  from t, o;
$$;

revoke execute on function
  public.analytics_period_totals(uuid, timestamptz, timestamptz, uuid)
from public, anon, authenticated;

notify pgrst, 'reload schema';
