-- ===========================================================================
-- Pesan dari meja (QR), bagian 1: pengaturan, menu, pesanan, pembayaran,
-- invoice, dan hak akses. Spek:
-- docs/superpowers/specs/2026-11-30-pesan-meja-qr-dan-invoice-design.md
--
-- anon tidak punya hak apa pun. Halaman tamu dilayani server lewat token.
-- Pesanan, pembayaran, dan invoice hanya ditulis lewat RPC (bagian 3).
-- ===========================================================================

do $$
begin
  if exists (select 1 from public.merchants where username = 'meja') then
    raise exception 'Merchant dengan username meja sudah ada. Ganti username-nya dulu sebelum migration ini dijalankan, kalau tidak akun itu terkunci.';
  end if;
end $$;

insert into public.reserved_usernames (name) values ('meja')
on conflict (name) do nothing;

create type public.order_status as enum ('PLACED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED');
create type public.order_payment_method as enum ('CASHIER', 'ONLINE');
create type public.order_payment_state as enum ('UNPAID', 'PAID');
create type public.order_payment_status as enum ('PENDING', 'PAID', 'EXPIRED', 'DUPLICATE');
create type public.order_payment_source as enum ('GATEWAY', 'CASHIER');

-- ---------------------------------------------------------------------------
-- Pengaturan
-- ---------------------------------------------------------------------------
alter table public.merchant_settings
  add column ordering_enabled boolean not null default false,
  add column order_pay_cashier boolean not null default true,
  add column order_pay_online boolean not null default false,
  add column order_tax_enabled boolean not null default false,
  add column order_tax_name text not null default 'PB1',
  add column order_tax_rate numeric(5, 2),
  add column order_tax_inclusive boolean not null default false,
  add constraint merchant_settings_order_method check (
    not ordering_enabled or order_pay_cashier or order_pay_online),
  add constraint merchant_settings_order_tax_name check (char_length(btrim(order_tax_name)) between 1 and 20),
  add constraint merchant_settings_order_tax_rate check (
    order_tax_rate is null or (order_tax_rate > 0 and order_tax_rate <= 100)),
  add constraint merchant_settings_order_tax_needs_rate check (
    not order_tax_enabled or order_tax_rate is not null);

grant update (ordering_enabled, order_pay_cashier, order_pay_online, order_tax_enabled,
  order_tax_name, order_tax_rate, order_tax_inclusive)
  on public.merchant_settings to authenticated;

create function public.enforce_ordering_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Hanya saat dinyalakan, supaya pengaturan lain tetap bisa disimpan
  -- setelah paket turun atau gateway terputus.
  if new.ordering_enabled and not old.ordering_enabled
     and (select m.subscription_tier from public.merchants m where m.id = new.merchant_id) = 'STARTER' then
    raise exception 'ordering_tier' using errcode = 'BK098';
  end if;
  if new.order_pay_online and not old.order_pay_online
     and not exists (select 1 from public.payment_connections c
                     where c.merchant_id = new.merchant_id and c.status = 'ACTIVE') then
    raise exception 'ordering_online_without_gateway' using errcode = 'BK101';
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_ordering_settings() from public, anon, authenticated;

create trigger merchant_settings_enforce_ordering
  before update on public.merchant_settings
  for each row execute function public.enforce_ordering_settings();

-- ---------------------------------------------------------------------------
-- Meja: token QR. anon tidak diberi kolom ini (grant-nya per kolom).
-- ---------------------------------------------------------------------------
alter table public.dining_tables
  add column qr_token text not null default replace(gen_random_uuid()::text, '-', ''),
  add column ordering_active boolean not null default true,
  add constraint dining_tables_qr_token_key unique (qr_token);

-- ---------------------------------------------------------------------------
-- Menu
-- ---------------------------------------------------------------------------
create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (id, merchant_id)
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  category_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text check (description is null or char_length(description) between 1 and 200),
  price integer not null check (price between 1 and 100000000),
  photo_path text,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Kategori wajib milik merchant yang sama.
  foreign key (category_id, merchant_id) references public.menu_categories (id, merchant_id) on delete cascade,
  constraint menu_items_photo_path_scoped check (photo_path is null or (
    photo_path like merchant_id::text || '/menu/%' and position('..' in photo_path) = 0))
);

create trigger menu_items_set_updated_at
  before update on public.menu_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Pesanan, item, pembayaran, invoice
-- ---------------------------------------------------------------------------
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  table_id uuid references public.dining_tables (id) on delete set null,
  table_label text not null,
  code text not null,
  access_token text not null unique
    default replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  idempotency_key uuid not null,
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 60),
  note text check (note is null or char_length(note) between 1 and 300),
  status public.order_status not null default 'PLACED',
  payment_method public.order_payment_method not null,
  payment_state public.order_payment_state not null default 'UNPAID',
  subtotal bigint not null check (subtotal > 0),
  tax_name text,
  tax_rate numeric(5, 2),
  tax_inclusive boolean not null default false,
  tax_amount bigint not null default 0 check (tax_amount >= 0),
  total bigint not null check (total > 0),
  expires_at timestamptz,
  paid_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (merchant_id, idempotency_key),
  unique (id, merchant_id)
);
create index orders_merchant_created_idx on public.orders (merchant_id, created_at desc);
create index orders_open_idx on public.orders (merchant_id, status)
  where status in ('PLACED', 'PREPARING', 'READY');
create index orders_table_idx on public.orders (table_id) where table_id is not null;

create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null,
  order_id uuid not null,
  menu_item_id uuid references public.menu_items (id) on delete set null,
  name text not null,
  unit_price integer not null,
  qty smallint not null check (qty between 1 and 50),
  note text check (note is null or char_length(note) between 1 and 120),
  position smallint not null,
  foreign key (order_id, merchant_id) references public.orders (id, merchant_id) on delete cascade
);
create index order_items_order_idx on public.order_items (order_id);
create index order_items_menu_idx on public.order_items (menu_item_id) where menu_item_id is not null;

create table public.order_payments (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null,
  order_id uuid not null,
  source public.order_payment_source not null,
  provider public.payment_provider,
  reference text not null unique check (char_length(reference) <= 50),
  gateway_transaction_id text,
  amount bigint not null check (amount > 0),
  status public.order_payment_status not null default 'PENDING',
  channel text check (channel is null or char_length(channel) <= 60),
  checkout_url text,
  expires_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (order_id, merchant_id) references public.orders (id, merchant_id) on delete cascade,
  constraint order_payments_gateway_provider check ((source = 'GATEWAY') = (provider is not null))
);
create index order_payments_order_idx on public.order_payments (order_id);
create index order_payments_merchant_idx on public.order_payments (merchant_id, created_at desc);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null,
  order_id uuid not null unique,
  number text not null,
  payment_id uuid references public.order_payments (id) on delete set null,
  seller jsonb not null,
  issued_at timestamptz not null default now(),
  unique (merchant_id, number),
  foreign key (order_id, merchant_id) references public.orders (id, merchant_id) on delete cascade
);
create index invoices_merchant_issued_idx on public.invoices (merchant_id, issued_at desc);
create index invoices_payment_idx on public.invoices (payment_id) where payment_id is not null;

create table public.merchant_invoice_settings (
  merchant_id uuid primary key references public.merchants (id) on delete cascade,
  business_name text check (business_name is null or char_length(btrim(business_name)) between 1 and 80),
  address text check (address is null or char_length(address) between 1 and 200),
  contact text check (contact is null or char_length(contact) between 1 and 80),
  tax_id text check (tax_id is null or char_length(tax_id) between 1 and 30),
  footer_note text check (footer_note is null or char_length(footer_note) between 1 and 300),
  number_prefix text not null default 'INV' check (number_prefix ~ '^[A-Z0-9]{2,8}$'),
  show_logo boolean not null default true,
  updated_at timestamptz not null default now()
);
create trigger merchant_invoice_settings_set_updated_at
  before update on public.merchant_invoice_settings
  for each row execute function public.set_updated_at();

-- Penghitung nomor, hanya disentuh fungsi SECURITY DEFINER.
create table public.order_counters (
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  day date not null,
  last integer not null default 0,
  primary key (merchant_id, day)
);
create table public.invoice_counters (
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  period text not null,
  last integer not null default 0,
  primary key (merchant_id, period)
);
create table public.order_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index order_attempts_ip_idx on public.order_attempts (ip_hash, created_at);
create index order_attempts_merchant_idx on public.order_attempts (merchant_id);

-- ---------------------------------------------------------------------------
-- Hak akses
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['menu_categories', 'menu_items', 'orders', 'order_items', 'order_payments',
    'invoices', 'merchant_invoice_settings', 'order_counters', 'invoice_counters', 'order_attempts']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  -- Pemilik membaca datanya sendiri.
  foreach t in array array['menu_categories', 'menu_items', 'orders', 'order_items', 'order_payments',
    'invoices', 'merchant_invoice_settings']
  loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = merchant_id)',
      t || '_read_own', t);
  end loop;
  -- Menu dan pengaturan invoice ditulis langsung oleh pemiliknya.
  foreach t in array array['menu_categories', 'menu_items', 'merchant_invoice_settings']
  loop
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = merchant_id)',
      t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = merchant_id) with check ((select auth.uid()) = merchant_id)',
      t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = merchant_id)',
      t || '_delete_own', t);
  end loop;
end $$;

grant delete on public.menu_categories, public.menu_items to authenticated;
grant insert (merchant_id, name, sort_order) on public.menu_categories to authenticated;
grant update (name, sort_order) on public.menu_categories to authenticated;
grant insert (merchant_id, category_id, name, description, price, photo_path, is_available, sort_order)
  on public.menu_items to authenticated;
grant update (category_id, name, description, price, photo_path, is_available, sort_order)
  on public.menu_items to authenticated;
grant insert (merchant_id, business_name, address, contact, tax_id, footer_note, number_prefix, show_logo)
  on public.merchant_invoice_settings to authenticated;
grant update (business_name, address, contact, tax_id, footer_note, number_prefix, show_logo)
  on public.merchant_invoice_settings to authenticated;

notify pgrst, 'reload schema';
