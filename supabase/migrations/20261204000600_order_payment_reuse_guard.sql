-- Ledger T4-M1: penjaga sisa waktu 2 menit di start_order_payment kini hanya
-- memblokir pembuatan link BARU. Memakai ulang link yang masih hidup tetap
-- jalan. Badan dari 20261204000400_checkout_concurrency.sql.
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
  if v_order.payment_state <> 'UNPAID' or v_order.status in ('COMPLETED', 'CANCELLED') then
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

  -- Sisa kurang dari 2 menit: link gateway baru akan hidup lebih lama dari pesanannya (F3).
  -- Setelah pemakaian ulang, supaya tamu yang memuat ulang tetap dapat link yang sudah hidup.
  if v_order.expires_at < now() + interval '2 minutes' then
    raise exception 'invalid_transition' using errcode = 'BK096';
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

notify pgrst, 'reload schema';
