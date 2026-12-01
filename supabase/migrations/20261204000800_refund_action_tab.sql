-- Pembayaran terlambat (late_paid_at, 30 hari terakhir) ikut tab ACTION agar uang yang perlu
-- dikembalikan terlihat di daftar booking, bukan hanya di kartu Hari ini. Jendela 30 hari sama
-- dengan getRefundRows. Baris tetap muncul di tab aslinya; tab lain tidak berubah.

create or replace function public.bookings_in_tab(p_tab text)
returns setof public.bookings
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_tab is null or p_tab not in ('ACTION', 'UPCOMING', 'HISTORY', 'CANCELLED') then
    raise exception 'Tab tidak dikenal' using errcode = '22023';
  end if;
  return query
    select b.*
    from public.bookings b
    where b.merchant_id = auth.uid()
      and (
        public.booking_tab(b) = p_tab
        or (p_tab = 'ACTION' and b.late_paid_at >= now() - interval '30 days')
      );
end;
$$;
revoke execute on function public.bookings_in_tab(text) from public, anon;
grant execute on function public.bookings_in_tab(text) to authenticated;

create or replace function public.dashboard_tab_counts()
returns table (action_count integer, upcoming_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (count(*) filter (where public.booking_tab(b) = 'ACTION'
                        or b.late_paid_at >= now() - interval '30 days'))::integer,
    (count(*) filter (where public.booking_tab(b) = 'UPCOMING'))::integer
  from public.bookings b
  where b.merchant_id = auth.uid()
    -- Hanya baris ini yang bisa masuk ACTION atau UPCOMING.
    and (b.status in ('PENDING', 'REQUESTED') or b.start_datetime >= now() - interval '7 days'
         or b.late_paid_at >= now() - interval '30 days');
$$;
revoke execute on function public.dashboard_tab_counts() from public, anon;
grant execute on function public.dashboard_tab_counts() to authenticated;
