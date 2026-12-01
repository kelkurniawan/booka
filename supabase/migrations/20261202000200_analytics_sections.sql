-- Analitik: bagian kehilangan, waktu, sumber daya, kanal, pesanan meja, dan
-- pengingat. Definisi mengikuti spek docs/superpowers/specs/2026-12-01-analitik-sunkist-design.md.
-- Pola sama dengan 20261202000100: periode [p_from, p_to), hari/jam/minggu/bulan
-- di Asia/Jakarta, merchant = (select auth.uid()) (tanpa sub = hasil kosong),
-- rentang divalidasi analytics_window (BK105). Tidak ada pembantu baru yang
-- menerima merchant_id; semua dihitung di dalam RPC.
--
-- "Memegang slot" = status <> 'CANCELLED' dan bukan PENDING kedaluwarsa
-- (cermin holdsSlot di TS). "Terkonfirmasi" = dibuat dalam periode dan kini
-- PAID/CONFIRMED (sama dengan kartu ringkasan).

-- ---------------------------------------------------------------------------
-- analytics_loss (L)
-- {"cancels": [{"category", "n"}], "no_show_by_dow": [{"dow", "marked", "no_show"}]}
-- cancels: booking dibuat dalam periode yang kini CANCELLED, per kategori
-- analytics_cancel_category, hanya kategori yang ada. no_show_by_dow: booking
-- berjadwal dalam periode yang ditandai, selalu 7 baris (Senin = 1).
-- ---------------------------------------------------------------------------
create function public.analytics_loss(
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
  v_cancels jsonb;
  v_dow jsonb;
begin
  perform public.analytics_window(p_from, p_to);

  select jsonb_agg(jsonb_build_object('category', c.category, 'n', c.n) order by c.n desc, c.category)
  into v_cancels
  from (
    select public.analytics_cancel_category(b.cancel_reason) as category, count(*) as n
    from public.bookings b
    where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
      and b.status = 'CANCELLED' and b.created_at >= p_from and b.created_at < p_to
    group by 1
  ) c;

  select jsonb_agg(jsonb_build_object('dow', d, 'marked', coalesce(x.marked, 0), 'no_show', coalesce(x.no_show, 0)) order by d)
  into v_dow
  from generate_series(1, 7) d
  left join (
    select extract(isodow from b.start_datetime at time zone 'Asia/Jakarta')::int as dow,
           count(*) filter (where b.attended_at is not null or b.no_show_at is not null) as marked,
           count(*) filter (where b.no_show_at is not null) as no_show
    from public.bookings b
    where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
      and b.start_datetime >= p_from and b.start_datetime < p_to
    group by 1
  ) x on x.dow = d;

  return jsonb_build_object('cancels', coalesce(v_cancels, '[]'::jsonb), 'no_show_by_dow', v_dow);
end;
$$;

-- ---------------------------------------------------------------------------
-- analytics_timing (L)
-- {"heat": [{"dow", "hour", "n"}], "hours": {"start", "end"},
--  "lead": [{"bucket", "n"}], "customers": [{"start", "new", "returning"}]}
-- heat: booking yang memegang slot per hari dan jam mulai Jakarta, hanya sel
-- berisi. hours: jam buka merchant (bawaan 8 sampai 21), dilebarkan ke jam
-- booking terluar (pola fitHours; end eksklusif, paling besar 24). lead:
-- booking terkonfirmasi menurut selisih tanggal Jakarta jadwal dan dibuat,
-- selalu 4 baris. customers: booking terkonfirmasi baru vs kembali; periode
-- <= 90 hari = 8 minggu terakhir (mulai Senin), selain itu per bulan.
-- ---------------------------------------------------------------------------
create function public.analytics_timing(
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
  v_unit text;
  v_first timestamp;
  v_last timestamp;
  v_lower timestamptz;
  v_heat jsonb;
  v_hours jsonb;
  v_lead jsonb;
  v_customers jsonb;
begin
  perform public.analytics_window(p_from, p_to);

  with h as (
    select b.start_datetime at time zone 'Asia/Jakarta' as local_start,
           extract(epoch from b.end_datetime - b.start_datetime) / 60 as minutes
    from public.bookings b
    where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
      and b.start_datetime >= p_from and b.start_datetime < p_to
      and b.status <> 'CANCELLED' and not (b.status = 'PENDING' and b.expires_at < now())
  ), cells as (
    select extract(isodow from h.local_start)::int as dow, extract(hour from h.local_start)::int as hour, count(*) as n
    from h group by 1, 2
  ), opening as (
    select floor(min(extract(epoch from a.start_time)) / 3600)::int as s,
           ceil(max(extract(epoch from a.end_time)) / 3600)::int as e
    from public.availability a
    where a.merchant_id = v_merchant
  ), edge as (
    select min(extract(hour from h.local_start))::int as s,
           ceil(max(extract(epoch from h.local_start::time) / 60 + h.minutes) / 60)::int as e
    from h
  )
  select (select jsonb_agg(jsonb_build_object('dow', c.dow, 'hour', c.hour, 'n', c.n) order by c.dow, c.hour) from cells c),
         jsonb_build_object(
           'start', least(coalesce(o.s, 8), coalesce(g.s, 24)),
           'end', least(24, greatest(coalesce(o.e, 21), coalesce(g.e, 0))))
  into v_heat, v_hours
  from opening o, edge g;

  select jsonb_agg(jsonb_build_object('bucket', k.bucket, 'n', coalesce(x.n, 0)) order by k.i)
  into v_lead
  from (values (1, 'SAME_DAY'), (2, 'D1_2'), (3, 'D3_7'), (4, 'GT_7')) k(i, bucket)
  left join (
    select case when d <= 0 then 'SAME_DAY' when d <= 2 then 'D1_2' when d <= 7 then 'D3_7' else 'GT_7' end as bucket,
           count(*) as n
    from (
      select (b.start_datetime at time zone 'Asia/Jakarta')::date - (b.created_at at time zone 'Asia/Jakarta')::date as d
      from public.bookings b
      where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
        and b.created_at >= p_from and b.created_at < p_to and b.status in ('PAID', 'CONFIRMED')
    ) y
    group by 1
  ) x on x.bucket = k.bucket;

  if p_to - p_from <= interval '90 days' then
    v_unit := 'week';
    v_last := date_trunc('week', (p_to at time zone 'Asia/Jakarta') - interval '1 microsecond');
    v_first := v_last - interval '7 weeks';
    -- 8 minggu terakhir walau periodenya lebih pendek.
    v_lower := v_first at time zone 'Asia/Jakarta';
  else
    v_unit := 'month';
    v_first := date_trunc('month', p_from at time zone 'Asia/Jakarta');
    v_last := (p_to at time zone 'Asia/Jakarta') - interval '1 microsecond';
    -- Ember bulan pertama parsial, sama dengan analytics_revenue.
    v_lower := p_from;
  end if;

  with c as (
    -- Kembali = nomor yang sama sudah punya booking terkonfirmasi lebih awal (layanan apa pun).
    select date_trunc(v_unit, b.created_at at time zone 'Asia/Jakarta') as bucket,
           exists (select 1 from public.bookings e
                   where e.merchant_id = v_merchant and e.customer_whatsapp = b.customer_whatsapp
                     and e.status in ('PAID', 'CONFIRMED') and e.created_at < b.created_at) as returning_c
    from public.bookings b
    where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
      and b.created_at >= v_lower and b.created_at < p_to
      and b.status in ('PAID', 'CONFIRMED')
  )
  select jsonb_agg(jsonb_build_object(
           'start', to_char(s.bucket, 'YYYY-MM-DD'),
           'new', (select count(*) from c where c.bucket = s.bucket and not c.returning_c),
           'returning', (select count(*) from c where c.bucket = s.bucket and c.returning_c)) order by s.bucket)
  into v_customers
  from generate_series(v_first, v_last, ('1 ' || v_unit)::interval) s(bucket);

  return jsonb_build_object('heat', coalesce(v_heat, '[]'::jsonb), 'hours', v_hours,
                            'lead', v_lead, 'customers', v_customers);
end;
$$;

-- ---------------------------------------------------------------------------
-- analytics_resources
-- {"services": [{"service_id", "name", "revenue", "confirmed"}],
--  "staff": [{"id", "name", "booked_min", "available_min"}] | null,
--  "courts": [{"id", "name", "booked_min", "available_min"}] | null,
--  "tables": [{"id", "label", "booked_min", "available_min"}] | null}
-- services: TIDAK disaring layanan (daftar untuk memilih saringan); 5 teratas
-- menurut uang masuk bagian booking lalu terkonfirmasi, sisanya satu baris
-- service_id null "Lainnya". Terisi (L): menit booking yang memegang slot dan
-- berjadwal dalam periode / menit jam kerja dalam periode. Staf memakai
-- staff_availability, staf tanpa jadwal dan lapangan/meja memakai jam buka
-- merchant. Staf/lapangan tampil bila aktif atau punya booking; null bila
-- tidak ada. Meja hanya untuk table_mode TABLE (mode AREA tidak mencatat meja).
-- ---------------------------------------------------------------------------
create function public.analytics_resources(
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
  v_services jsonb;
  v_staff jsonb;
  v_courts jsonb;
  v_tables jsonb;
begin
  perform public.analytics_window(p_from, p_to);

  with s as (
    select b.service_id,
           coalesce(sum(b.amount_due_now) filter (where b.paid_at >= p_from and b.paid_at < p_to), 0)
             + coalesce(sum(b.amount_due_on_site) filter (where b.paid_on_site_at >= p_from and b.paid_on_site_at < p_to), 0) as revenue,
           count(*) filter (where b.created_at >= p_from and b.created_at < p_to and b.status in ('PAID', 'CONFIRMED')) as confirmed
    from public.bookings b
    where b.merchant_id = v_merchant
      and ((b.paid_at >= p_from and b.paid_at < p_to)
        or (b.paid_on_site_at >= p_from and b.paid_on_site_at < p_to)
        or (b.created_at >= p_from and b.created_at < p_to))
    group by b.service_id
  ), ranked as (
    select s.*, row_number() over (order by s.service_id is null, s.revenue desc, s.confirmed desc, s.service_id) as rn
    from s where s.revenue > 0 or s.confirmed > 0
  ), rows_ as (
    select r.rn, r.service_id, v.name, r.revenue, r.confirmed
    from ranked r join public.services v on v.id = r.service_id and v.merchant_id = v_merchant
    where r.rn <= 5
    union all
    select 6, null, 'Lainnya', sum(r.revenue), sum(r.confirmed)
    from ranked r
    where r.rn > 5 or r.service_id is null
      or not exists (select 1 from public.services v where v.id = r.service_id and v.merchant_id = v_merchant)
    having count(*) > 0
  )
  select jsonb_agg(jsonb_build_object('service_id', x.service_id, 'name', x.name,
                                      'revenue', x.revenue::bigint, 'confirmed', x.confirmed) order by x.rn)
  into v_services
  from rows_ x;

  with days as (
    select extract(isodow from d)::int as dow
    from generate_series(date_trunc('day', p_from at time zone 'Asia/Jakarta'),
                         (p_to at time zone 'Asia/Jakarta') - interval '1 microsecond', interval '1 day') d
  ), open_min as (
    -- Menit jam buka merchant dalam periode.
    select coalesce(sum(extract(epoch from a.end_time - a.start_time) / 60), 0) as m
    from days join public.availability a on a.merchant_id = v_merchant and a.day_of_week = days.dow
  ), held as (
    select b.staff_id, b.court_id, b.table_id, b.joined_table_id,
           extract(epoch from b.end_datetime - b.start_datetime) / 60 as m
    from public.bookings b
    where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
      and b.start_datetime >= p_from and b.start_datetime < p_to
      and b.status <> 'CANCELLED' and not (b.status = 'PENDING' and b.expires_at < now())
  ), st as (
    select t.id, t.name, t.sort_order, t.is_active,
           coalesce((select sum(h.m) from held h where h.staff_id = t.id), 0) as booked,
           case when exists (select 1 from public.staff_availability a where a.staff_id = t.id and a.merchant_id = v_merchant)
             then (select coalesce(sum(extract(epoch from a.end_time - a.start_time) / 60), 0)
                   from days join public.staff_availability a
                     on a.staff_id = t.id and a.merchant_id = v_merchant and a.day_of_week = days.dow)
             else (select m from open_min) end as available
    from public.staff t
    where t.merchant_id = v_merchant
  )
  select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'booked_min', round(st.booked)::bigint,
                                      'available_min', round(st.available)::bigint) order by st.sort_order, st.name)
  into v_staff
  from st
  where st.is_active or st.booked > 0;

  with days as (
    select extract(isodow from d)::int as dow
    from generate_series(date_trunc('day', p_from at time zone 'Asia/Jakarta'),
                         (p_to at time zone 'Asia/Jakarta') - interval '1 microsecond', interval '1 day') d
  ), open_min as (
    select coalesce(sum(extract(epoch from a.end_time - a.start_time) / 60), 0) as m
    from days join public.availability a on a.merchant_id = v_merchant and a.day_of_week = days.dow
  ), held as (
    select b.court_id, b.table_id, b.joined_table_id,
           extract(epoch from b.end_datetime - b.start_datetime) / 60 as m
    from public.bookings b
    where b.merchant_id = v_merchant and (p_service_id is null or b.service_id = p_service_id)
      and b.start_datetime >= p_from and b.start_datetime < p_to
      and b.status <> 'CANCELLED' and not (b.status = 'PENDING' and b.expires_at < now())
      and (b.court_id is not null or b.table_id is not null)
  ), ct as (
    select c.id, c.name, c.sort_order, c.is_active,
           coalesce((select sum(h.m) from held h where h.court_id = c.id), 0) as booked
    from public.courts c
    where c.merchant_id = v_merchant
  ), tb as (
    select t.id, t.name, t.sort_order,
           coalesce((select sum(h.m) from held h where h.table_id = t.id or h.joined_table_id = t.id), 0) as booked
    from public.dining_tables t
    join public.merchant_settings ms on ms.merchant_id = t.merchant_id and ms.table_mode = 'TABLE'
    where t.merchant_id = v_merchant
  )
  select (select jsonb_agg(jsonb_build_object('id', ct.id, 'name', ct.name, 'booked_min', round(ct.booked)::bigint,
                                              'available_min', round(o.m)::bigint) order by ct.sort_order, ct.name)
          from ct where ct.is_active or ct.booked > 0),
         (select jsonb_agg(jsonb_build_object('id', tb.id, 'label', tb.name, 'booked_min', round(tb.booked)::bigint,
                                              'available_min', round(o.m)::bigint) order by tb.sort_order, tb.name)
          from tb)
  into v_courts, v_tables
  from open_min o;

  -- staff/courts/tables sengaja null (bukan []) bila tidak dipakai.
  return jsonb_build_object('services', coalesce(v_services, '[]'::jsonb),
                            'staff', v_staff, 'courts', v_courts, 'tables', v_tables);
end;
$$;

-- ---------------------------------------------------------------------------
-- analytics_channels (tidak disaring layanan)
-- {"revenue_by_channel": [{"channel", "revenue"}], "links": [{"link_id", "label", "clicks"}],
--  "vouchers": [{"voucher_id", "code", "used", "discount", "revenue", "new_customers"}]}
-- revenue_by_channel: uang masuk bagian booking (definisi kartu 1) per kanal
-- booking dengan aturan funnel_summary: kanal tautan iklan, lalu utm_source,
-- lalu LANGSUNG. links: klik LINK_CLICK dalam periode per tautan (tautan
-- tersembunyi tanpa klik tidak tampil). vouchers: booking terkonfirmasi
-- dalam periode per voucher; revenue = uang yang sudah diterima dari booking
-- itu; new_customers = nomor tanpa booking terkonfirmasi lebih awal.
-- ---------------------------------------------------------------------------
create function public.analytics_channels(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := (select auth.uid());
  v_channels jsonb;
  v_links jsonb;
  v_vouchers jsonb;
begin
  perform public.analytics_window(p_from, p_to);

  select jsonb_agg(jsonb_build_object('channel', x.channel, 'revenue', x.revenue::bigint) order by x.revenue desc, x.channel)
  into v_channels
  from (
    select coalesce(l.channel::text, b.utm_source, 'LANGSUNG') as channel,
           coalesce(sum(b.amount_due_now) filter (where b.paid_at >= p_from and b.paid_at < p_to), 0)
             + coalesce(sum(b.amount_due_on_site) filter (where b.paid_on_site_at >= p_from and b.paid_on_site_at < p_to), 0) as revenue
    from public.bookings b
    left join public.ad_links l on l.id = b.ad_link_id and l.merchant_id = b.merchant_id
    where b.merchant_id = v_merchant
      and ((b.paid_at >= p_from and b.paid_at < p_to) or (b.paid_on_site_at >= p_from and b.paid_on_site_at < p_to))
    group by 1
  ) x;

  select jsonb_agg(jsonb_build_object('link_id', x.id, 'label', x.label, 'clicks', x.clicks) order by x.clicks desc, x.sort_order, x.label)
  into v_links
  from (
    select m.id, m.label, m.sort_order, m.is_visible,
           (select count(*) from public.funnel_events e
            where e.merchant_id = v_merchant and e.merchant_link_id = m.id and e.kind = 'LINK_CLICK'
              and e.created_at >= p_from and e.created_at < p_to) as clicks
    from public.merchant_links m
    where m.merchant_id = v_merchant
  ) x
  where x.is_visible or x.clicks > 0;

  select jsonb_agg(jsonb_build_object('voucher_id', x.voucher_id, 'code', x.code, 'used', x.used,
                                      'discount', x.discount::bigint, 'revenue', x.revenue::bigint,
                                      'new_customers', x.new_customers) order by x.used desc, x.code)
  into v_vouchers
  from (
    select u.voucher_id, coalesce(v.code, max(u.voucher_code)) as code, count(*) as used,
           sum(u.discount_amount) as discount, sum(u.received) as revenue,
           count(distinct u.customer_whatsapp) filter (where u.is_new) as new_customers
    from (
      select b.voucher_id, b.voucher_code, b.discount_amount, b.customer_whatsapp,
             (case when b.paid_at is not null then b.amount_due_now else 0 end
               + case when b.paid_on_site_at is not null then b.amount_due_on_site else 0 end) as received,
             not exists (select 1 from public.bookings e
                         where e.merchant_id = v_merchant and e.customer_whatsapp = b.customer_whatsapp
                           and e.status in ('PAID', 'CONFIRMED') and e.created_at < b.created_at) as is_new
      from public.bookings b
      where b.merchant_id = v_merchant and b.voucher_id is not null
        and b.created_at >= p_from and b.created_at < p_to and b.status in ('PAID', 'CONFIRMED')
    ) u
    left join public.vouchers v on v.id = u.voucher_id and v.merchant_id = v_merchant
    group by u.voucher_id, v.code
  ) x;

  return jsonb_build_object('revenue_by_channel', coalesce(v_channels, '[]'::jsonb),
                            'links', coalesce(v_links, '[]'::jsonb),
                            'vouchers', coalesce(v_vouchers, '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- analytics_orders (tidak disaring layanan)
-- {"revenue", "count", "tax", "top_items": [{"name", "qty"}]} atau null bila
-- merchant tidak punya meja berpesan aktif dan belum pernah punya pesanan.
-- Pesanan = payment_state PAID dengan paid_at dalam periode, sama dengan seri
-- pesanan meja di analytics_revenue (pesanan batal belum lunas tidak masuk).
-- ---------------------------------------------------------------------------
create function public.analytics_orders(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := (select auth.uid());
  v_totals jsonb;
  v_items jsonb;
begin
  perform public.analytics_window(p_from, p_to);

  if not exists (select 1 from public.orders o where o.merchant_id = v_merchant)
     and not (exists (select 1 from public.merchant_settings s where s.merchant_id = v_merchant and s.ordering_enabled)
              and exists (select 1 from public.dining_tables t where t.merchant_id = v_merchant and t.ordering_active)) then
    return null;
  end if;

  select jsonb_build_object('revenue', coalesce(sum(o.total), 0)::bigint, 'count', count(*),
                            'tax', coalesce(sum(o.tax_amount), 0)::bigint)
  into v_totals
  from public.orders o
  where o.merchant_id = v_merchant and o.payment_state = 'PAID' and o.paid_at >= p_from and o.paid_at < p_to;

  select jsonb_agg(jsonb_build_object('name', x.name, 'qty', x.qty) order by x.qty desc, x.name)
  into v_items
  from (
    select i.name, sum(i.qty) as qty
    from public.order_items i
    join public.orders o on o.id = i.order_id and o.merchant_id = i.merchant_id
    where o.merchant_id = v_merchant and o.payment_state = 'PAID' and o.paid_at >= p_from and o.paid_at < p_to
    group by i.name
    order by 2 desc, 1
    limit 5
  ) x;

  return v_totals || jsonb_build_object('top_items', coalesce(v_items, '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- analytics_notifications (tidak disaring layanan)
-- [{"channel", "sent", "failed"}], hanya kanal yang punya SENT/FAILED dalam
-- periode (menurut created_at). SKIPPED dan PENDING tidak dihitung.
-- ---------------------------------------------------------------------------
create function public.analytics_notifications(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := (select auth.uid());
  v_rows jsonb;
begin
  perform public.analytics_window(p_from, p_to);

  select jsonb_agg(jsonb_build_object('channel', x.channel, 'sent', x.sent, 'failed', x.failed) order by x.channel)
  into v_rows
  from (
    select n.channel, count(*) filter (where n.status = 'SENT') as sent, count(*) filter (where n.status = 'FAILED') as failed
    from public.notification_log n
    where n.merchant_id = v_merchant and n.status in ('SENT', 'FAILED')
      and n.created_at >= p_from and n.created_at < p_to
    group by n.channel
  ) x;

  return coalesce(v_rows, '[]'::jsonb);
end;
$$;

revoke execute on function
  public.analytics_loss(timestamptz, timestamptz, uuid),
  public.analytics_timing(timestamptz, timestamptz, uuid),
  public.analytics_resources(timestamptz, timestamptz, uuid),
  public.analytics_channels(timestamptz, timestamptz),
  public.analytics_orders(timestamptz, timestamptz),
  public.analytics_notifications(timestamptz, timestamptz)
from public, anon, authenticated;
grant execute on function
  public.analytics_loss(timestamptz, timestamptz, uuid),
  public.analytics_timing(timestamptz, timestamptz, uuid),
  public.analytics_resources(timestamptz, timestamptz, uuid),
  public.analytics_channels(timestamptz, timestamptz),
  public.analytics_orders(timestamptz, timestamptz),
  public.analytics_notifications(timestamptz, timestamptz)
to authenticated;

notify pgrst, 'reload schema';
