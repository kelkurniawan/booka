-- Katalog metode bayar, batas nominal per provider, dan pengaturan metode merchant.

create function public.payment_method_catalog()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['qris', 'va_bca', 'va_bni', 'va_bri', 'va_mandiri', 'va_permata',
               'gopay', 'shopeepay', 'dana', 'ovo', 'card', 'alfamart', 'indomaret']::text[]
$$;
grant execute on function public.payment_method_catalog() to anon, authenticated, service_role;

create table public.payment_method_limits (
  provider public.payment_provider not null,
  method text not null check (method = any (public.payment_method_catalog())),
  min_amount bigint not null check (min_amount > 0),
  max_amount bigint not null,
  primary key (provider, method),
  check (max_amount >= min_amount)
);
revoke all on public.payment_method_limits from anon, authenticated;
alter table public.payment_method_limits enable row level security;
grant select on public.payment_method_limits to service_role;

-- Dokumen resmi tidak tegas atau saling berbeda per kanal, jadi dipilih min lebih
-- tinggi dan maks lebih rendah (sisi aman). Sumber:
--   Midtrans: https://docs.midtrans.com/docs/is-there-a-minimum-and-maximum-transaction-value-that-i-can-charge-with-midtrans
--   Xendit retail: https://docs.xendit.co/xenpayments/retail-outlet/rules-and-limitations (min 10.000; Alfamart maks 2.500.000, Indomaret 5.000.000)
--   Xendit e-wallet: https://docs.xendit.co/ewallet/rules-and-limitation
--   Xendit VA: https://docs.xendit.co/xenpayments/virtual-account (Mandiri contoh 1 - 50.000.000.000; kanal ATM/m-banking bisa lebih rendah)
-- QRIS: sama dengan src/lib/booking/payment-mode.ts (1.500 sampai 10.000.000).
insert into public.payment_method_limits (provider, method, min_amount, max_amount)
select p.provider, m.method, m.min_amount, m.max_amount
from (values ('MIDTRANS'::public.payment_provider), ('XENDIT')) as p(provider)
cross join (values
  ('qris', 1500, 10000000),
  ('va_bca', 10000, 50000000),
  ('va_bni', 10000, 50000000),
  ('va_bri', 10000, 50000000),
  ('va_mandiri', 10000, 50000000),
  ('va_permata', 10000, 50000000),
  ('gopay', 1000, 10000000),
  ('shopeepay', 1000, 2000000),
  ('dana', 1000, 2000000),
  ('ovo', 1000, 2000000),
  ('card', 10000, 50000000),
  ('alfamart', 10000, 2500000),
  ('indomaret', 10000, 2500000)
) as m(method, min_amount, max_amount)
where not (p.provider = 'MIDTRANS' and m.method in ('dana', 'ovo'))
  and not (p.provider = 'XENDIT' and m.method = 'gopay');

alter table public.merchant_settings
  add column payment_methods text[] not null default array['qris'],
  add column default_payment_method text,
  add column unavailable_methods text[] not null default '{}',
  add constraint merchant_settings_payment_methods check (
    cardinality(payment_methods) >= 1 and payment_methods <@ public.payment_method_catalog()),
  add constraint merchant_settings_default_method check (
    default_payment_method is null or default_payment_method = any (payment_methods)),
  add constraint merchant_settings_unavailable_methods check (
    unavailable_methods <@ public.payment_method_catalog());

grant select (payment_methods, default_payment_method, unavailable_methods)
  on public.merchant_settings to authenticated;
grant update (payment_methods, default_payment_method, unavailable_methods)
  on public.merchant_settings to authenticated;

-- Dipanggil server saat gateway menolak metode; idempoten.
create function public.mark_method_unavailable(p_merchant_id uuid, p_method text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.merchant_settings
  set unavailable_methods = array_append(unavailable_methods, p_method)
  where merchant_id = p_merchant_id
    and p_method = any (public.payment_method_catalog())
    and not (p_method = any (unavailable_methods));
$$;
revoke execute on function public.mark_method_unavailable(uuid, text) from public, anon, authenticated;
grant execute on function public.mark_method_unavailable(uuid, text) to service_role;
