-- ===========================================================================
-- Pesan dari meja, bagian 3: mesin pesanan, pembayaran, dan invoice.
--
-- Uang dan status hanya dihitung di sini. Semua penulis memegang advisory
-- lock merchant yang sama dengan mesin booking.
--
-- Satu jalur pelunasan: settle_order_payment, dipakai webhook dan kasir.
--
-- Errcode: BK090 pesanan tidak diterima, BK091 menu tidak tersedia, BK092
-- payload tidak valid, BK093 terlalu banyak pesanan belum lunas, BK094 cara
-- bayar tidak tersedia, BK095 total berubah, BK096 aksi tidak berlaku untuk
-- status ini, BK097 belum lunas, BK099 tidak ditemukan, BK102 nominal beda.
-- ===========================================================================

-- Cermin TypeScript: orderTotals() di src/lib/orders/totals.ts.
create function public.order_tax(p_subtotal bigint, p_rate numeric, p_inclusive boolean,
  out tax bigint, out total bigint)
language sql
immutable
set search_path = ''
as $$
  select t.tax, case when p_inclusive then p_subtotal else p_subtotal + t.tax end
  from (select case
          when p_rate is null then 0::bigint
          when p_inclusive then p_subtotal - round(p_subtotal * 100 / (100 + p_rate))::bigint
          else round(p_subtotal * p_rate / 100)::bigint
        end as tax) t;
$$;

create function public.expire_table_orders(p_merchant_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  with gone as (
    update public.orders
       set status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'PAYMENT_EXPIRED'
     where merchant_id = p_merchant_id and status = 'PLACED' and payment_state = 'UNPAID'
       and expires_at is not null and expires_at <= now()
    returning id
  )
  update public.order_payments p set status = 'EXPIRED'
    from gone where p.order_id = gone.id and p.status = 'PENDING';
$$;

create function public.check_table_order_rate_limit(p_ip_hash text, p_merchant_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.order_attempts where created_at < now() - interval '1 hour';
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

create function public.create_table_order(
  p_qr_token text,
  p_key uuid,
  p_items jsonb,
  p_customer_name text,
  p_note text,
  p_method public.order_payment_method,
  p_expected_total bigint
)
returns table (order_id uuid, access_token text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_table record;
  v_settings record;
  v_order uuid;
  v_token text;
  v_lines integer;
  v_subtotal bigint;
  v_tax record;
  v_rate numeric;
  v_day date := (now() at time zone 'Asia/Jakarta')::date;
  v_seq integer;
  v_name text := btrim(coalesce(p_customer_name, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select t.id, t.merchant_id, t.name, t.ordering_active, m.subscription_tier
    into v_table
    from public.dining_tables t
    join public.merchants m on m.id = t.merchant_id
   where t.qr_token = p_qr_token;
  if not found then
    raise exception 'qr_not_found' using errcode = 'BK099';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_table.merchant_id::text));
  perform public.expire_table_orders(v_table.merchant_id);

  -- Kirim ulang (ketuk dua kali, jaringan putus) mengembalikan pesanan lama.
  select o.id, o.access_token into v_order, v_token from public.orders o
   where o.merchant_id = v_table.merchant_id and o.idempotency_key = p_key;
  if found then
    return query select v_order, v_token;
    return;
  end if;

  select * into v_settings from public.merchant_settings s where s.merchant_id = v_table.merchant_id;
  if not found or not v_settings.ordering_enabled or not v_table.ordering_active
     or v_table.subscription_tier = 'STARTER' then
    raise exception 'ordering_closed' using errcode = 'BK090';
  end if;

  if p_method is null
     or (p_method = 'CASHIER' and not v_settings.order_pay_cashier)
     or (p_method = 'ONLINE' and (not v_settings.order_pay_online or not exists (
           select 1 from public.payment_connections c
           where c.merchant_id = v_table.merchant_id and c.status = 'ACTIVE'))) then
    raise exception 'payment_method_unavailable' using errcode = 'BK094';
  end if;

  if p_key is null or char_length(v_name) not between 1 and 60 or char_length(coalesce(v_note, '')) > 300
     or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'invalid_order' using errcode = 'BK092';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e ->> 'id', '') !~ '^[0-9a-fA-F-]{36}$'
       or coalesce(e ->> 'qty', '') !~ '^[0-9]{1,2}$'
       or char_length(coalesce(e ->> 'note', '')) > 120
  ) then
    raise exception 'invalid_order' using errcode = 'BK092';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e where (e ->> 'qty')::integer not between 1 and 50) then
    raise exception 'invalid_order' using errcode = 'BK092';
  end if;

  if (select count(*) from public.orders o
       where o.table_id = v_table.id and o.payment_state = 'UNPAID' and o.status <> 'CANCELLED') >= 5 then
    raise exception 'table_order_limit' using errcode = 'BK093';
  end if;

  select count(i.id), sum(i.price::bigint * (e ->> 'qty')::integer)
    into v_lines, v_subtotal
    from jsonb_array_elements(p_items) e
    left join public.menu_items i
      on i.id = (e ->> 'id')::uuid and i.merchant_id = v_table.merchant_id and i.is_available;
  if v_lines <> jsonb_array_length(p_items) then
    raise exception 'item_unavailable' using errcode = 'BK091';
  end if;

  v_rate := case when v_settings.order_tax_enabled then v_settings.order_tax_rate end;
  select * into v_tax from public.order_tax(v_subtotal, v_rate,
    v_settings.order_tax_enabled and v_settings.order_tax_inclusive);
  if p_expected_total is distinct from v_tax.total then
    raise exception 'total_changed' using errcode = 'BK095';
  end if;

  insert into public.order_counters as c (merchant_id, day, last) values (v_table.merchant_id, v_day, 1)
    on conflict (merchant_id, day) do update set last = c.last + 1
    returning c.last into v_seq;

  insert into public.orders as o (merchant_id, table_id, table_label, code, idempotency_key, customer_name,
    note, payment_method, subtotal, tax_name, tax_rate, tax_inclusive, tax_amount, total, expires_at)
  values (v_table.merchant_id, v_table.id, v_table.name,
    'A' || lpad(v_seq::text, greatest(3, char_length(v_seq::text)), '0'), p_key, v_name, v_note, p_method,
    v_subtotal,
    case when v_rate is not null then v_settings.order_tax_name end,
    v_rate,
    v_rate is not null and v_settings.order_tax_inclusive,
    v_tax.tax, v_tax.total,
    case when p_method = 'ONLINE' then now() + interval '30 minutes' end)
  returning o.id, o.access_token into v_order, v_token;

  insert into public.order_items (merchant_id, order_id, menu_item_id, name, unit_price, qty, note, position)
  select v_table.merchant_id, v_order, i.id, i.name, i.price, (e.value ->> 'qty')::smallint,
         nullif(btrim(coalesce(e.value ->> 'note', '')), ''), e.ordinality::smallint
    from jsonb_array_elements(p_items) with ordinality e
    join public.menu_items i on i.id = (e.value ->> 'id')::uuid;

  return query select v_order, v_token;
end;
$$;

create function public.set_order_status(p_order_id uuid, p_status public.order_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := auth.uid();
  v_order record;
begin
  if v_merchant is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_merchant::text));
  perform public.expire_table_orders(v_merchant);
  select * into v_order from public.orders where id = p_order_id and merchant_id = v_merchant for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'BK099';
  end if;

  if p_status = 'CANCELLED' then
    if v_order.status in ('COMPLETED', 'CANCELLED') then
      raise exception 'invalid_transition' using errcode = 'BK096';
    end if;
    update public.orders set status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'MERCHANT', expires_at = null
      where id = p_order_id;
    update public.order_payments set status = 'EXPIRED' where order_id = p_order_id and status = 'PENDING';
    return;
  end if;

  if not ((v_order.status = 'PLACED' and p_status = 'PREPARING')
       or (v_order.status = 'PREPARING' and p_status = 'READY')
       or (v_order.status = 'READY' and p_status = 'COMPLETED')) then
    raise exception 'invalid_transition' using errcode = 'BK096';
  end if;
  if v_order.payment_state <> 'PAID'
     and (p_status = 'COMPLETED' or (p_status = 'PREPARING' and v_order.payment_method = 'ONLINE')) then
    raise exception 'order_unpaid' using errcode = 'BK097';
  end if;
  update public.orders set status = p_status where id = p_order_id;
end;
$$;

-- Fungsi tamu: dipanggil server dengan token dari URL.
create function public.cancel_order_by_guest(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant uuid;
  v_order record;
begin
  select merchant_id into v_merchant from public.orders where access_token = p_token;
  if not found then
    raise exception 'order_not_found' using errcode = 'BK099';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_merchant::text));
  perform public.expire_table_orders(v_merchant);
  select * into v_order from public.orders where access_token = p_token for update;
  if v_order.status <> 'PLACED' or v_order.payment_state <> 'UNPAID' then
    raise exception 'invalid_transition' using errcode = 'BK096';
  end if;
  update public.orders set status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'CUSTOMER', expires_at = null
    where id = v_order.id;
  update public.order_payments set status = 'EXPIRED' where order_id = v_order.id and status = 'PENDING';
end;
$$;

create function public.switch_order_payment(p_token text, p_method public.order_payment_method)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant uuid;
  v_order record;
  v_settings record;
begin
  select merchant_id into v_merchant from public.orders where access_token = p_token;
  if not found then
    raise exception 'order_not_found' using errcode = 'BK099';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_merchant::text));
  perform public.expire_table_orders(v_merchant);
  select * into v_order from public.orders where access_token = p_token for update;
  if v_order.payment_state <> 'UNPAID' or v_order.status in ('COMPLETED', 'CANCELLED') then
    raise exception 'invalid_transition' using errcode = 'BK096';
  end if;
  select * into v_settings from public.merchant_settings where merchant_id = v_merchant;
  if p_method is null
     or (p_method = 'CASHIER' and not v_settings.order_pay_cashier)
     or (p_method = 'ONLINE' and not v_settings.order_pay_online) then
    raise exception 'payment_method_unavailable' using errcode = 'BK094';
  end if;
  -- Pesanan yang pindah cara bayar tidak lagi kedaluwarsa: dapur sudah melihatnya
  -- (dari kasir), atau tamu memilih membayar di kasir.
  update public.orders set payment_method = p_method, expires_at = null
    where id = v_order.id and payment_method <> p_method;
end;
$$;

create function public.start_order_payment(p_token text, p_provider public.payment_provider)
returns table (payment_id uuid, reference text, amount bigint, checkout_url text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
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

-- Satu-satunya jalur pelunasan. Aman dipanggil berulang.
create function public.settle_order_payment(p_payment_id uuid, p_amount bigint, p_channel text, p_txn text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant uuid;
  v_payment record;
  v_order record;
  v_cfg record;
  v_period text := to_char(now() at time zone 'Asia/Jakarta', 'YYYYMM');
  v_seq integer;
  v_logo text;
  v_name text;
begin
  select merchant_id into v_merchant from public.order_payments where id = p_payment_id;
  if not found then
    raise exception 'payment_not_found' using errcode = 'BK099';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_merchant::text));
  select * into v_payment from public.order_payments where id = p_payment_id for update;
  select * into v_order from public.orders where id = v_payment.order_id for update;

  if v_payment.status in ('PAID', 'DUPLICATE') then
    return case v_payment.status when 'PAID' then 'ALREADY' else 'DUPLICATE' end;
  end if;
  if p_amount is distinct from v_payment.amount then
    raise exception 'amount_mismatch' using errcode = 'BK102';
  end if;

  -- Uang untuk pesanan yang sudah lunas atau batal: harus dikembalikan manual.
  if v_order.payment_state = 'PAID' or v_order.status = 'CANCELLED' then
    update public.order_payments
       set status = 'DUPLICATE', paid_at = now(), channel = left(p_channel, 60),
           gateway_transaction_id = coalesce(p_txn, gateway_transaction_id)
     where id = p_payment_id;
    return 'DUPLICATE';
  end if;

  update public.order_payments
     set status = 'PAID', paid_at = now(), channel = left(p_channel, 60),
         gateway_transaction_id = coalesce(p_txn, gateway_transaction_id)
   where id = p_payment_id;
  update public.order_payments set status = 'EXPIRED'
   where order_id = v_order.id and status = 'PENDING';
  update public.orders set payment_state = 'PAID', paid_at = now(), expires_at = null
   where id = v_order.id;

  select * into v_cfg from public.merchant_invoice_settings where merchant_id = v_merchant;
  select coalesce(v_cfg.business_name, m.full_name, m.username, 'Merchant') into v_name
    from public.merchants m where m.id = v_merchant;
  if coalesce(v_cfg.show_logo, true) then
    select t.logo_path into v_logo from public.merchant_themes t where t.merchant_id = v_merchant;
  end if;

  insert into public.invoice_counters as c (merchant_id, period, last) values (v_merchant, v_period, 1)
    on conflict (merchant_id, period) do update set last = c.last + 1
    returning c.last into v_seq;

  -- Identitas disalin: mengubah pengaturan tidak mengubah invoice lama.
  insert into public.invoices (merchant_id, order_id, number, payment_id, seller)
  values (v_merchant, v_order.id,
    coalesce(v_cfg.number_prefix, 'INV') || '-' || v_period || '-'
      || lpad(v_seq::text, greatest(4, char_length(v_seq::text)), '0'),
    p_payment_id,
    jsonb_build_object('name', v_name, 'address', v_cfg.address, 'contact', v_cfg.contact,
      'tax_id', v_cfg.tax_id, 'footer_note', v_cfg.footer_note, 'logo_path', v_logo));
  return 'PAID';
end;
$$;

create function public.mark_order_paid_cashier(p_order_id uuid, p_channel text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := auth.uid();
  v_order record;
  v_payment uuid;
begin
  if v_merchant is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_channel is null or p_channel not in ('TUNAI', 'KARTU', 'QRIS_KASIR', 'TRANSFER', 'LAINNYA') then
    raise exception 'invalid_channel' using errcode = 'BK092';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_merchant::text));
  perform public.expire_table_orders(v_merchant);
  select * into v_order from public.orders where id = p_order_id and merchant_id = v_merchant for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'BK099';
  end if;
  if v_order.payment_state = 'PAID' or v_order.status = 'CANCELLED' then
    raise exception 'invalid_transition' using errcode = 'BK096';
  end if;
  insert into public.order_payments (merchant_id, order_id, source, reference, amount)
  values (v_merchant, p_order_id, 'CASHIER', 'kasir_' || replace(p_order_id::text, '-', ''), v_order.total)
  returning id into v_payment;
  perform public.settle_order_payment(v_payment, v_order.total, p_channel, null);
end;
$$;

revoke execute on function
  public.order_tax(bigint, numeric, boolean),
  public.expire_table_orders(uuid),
  public.check_table_order_rate_limit(text, uuid),
  public.create_table_order(text, uuid, jsonb, text, text, public.order_payment_method, bigint),
  public.set_order_status(uuid, public.order_status),
  public.cancel_order_by_guest(text),
  public.switch_order_payment(text, public.order_payment_method),
  public.start_order_payment(text, public.payment_provider),
  public.settle_order_payment(uuid, bigint, text, text),
  public.mark_order_paid_cashier(uuid, text)
  from public, anon, authenticated;
grant execute on function public.set_order_status(uuid, public.order_status),
  public.mark_order_paid_cashier(uuid, text) to authenticated;
grant execute on function
  public.expire_table_orders(uuid),
  public.check_table_order_rate_limit(text, uuid),
  public.create_table_order(text, uuid, jsonb, text, text, public.order_payment_method, bigint),
  public.cancel_order_by_guest(text),
  public.switch_order_payment(text, public.order_payment_method),
  public.start_order_payment(text, public.payment_provider),
  public.settle_order_payment(uuid, bigint, text, text)
  to service_role;

notify pgrst, 'reload schema';
