-- ===========================================================================
-- Akun demo per sektor (spec docs/superpowers/specs/2026-12-02-akun-demo-design.md).
--
-- `demo_role` OWNER menandai pemilik yang boleh membuat dan masuk ke akun demo;
-- DEMO menandai akun demo satu sektor. Kedua kolom hanya ditulis service_role:
-- UPDATE authenticated per kolom sejak init_schema dan INSERT per kolom sejak
-- 20261203000100, keduanya tidak memuat kolom baru ini.
-- ===========================================================================

do $$
begin
  if exists (select 1 from public.merchants where username like 'demo-%') then
    raise exception 'Merchant dengan username demo-* sudah ada. Ganti username-nya dulu sebelum migration ini dijalankan.';
  end if;
end $$;

alter table public.merchants
  add column demo_role text,
  add column demo_sector text,
  add constraint merchants_demo_role_check check (demo_role in ('OWNER', 'DEMO')),
  add constraint merchants_demo_sector_check check (
    demo_sector in ('salon', 'barbershop', 'restoran', 'lapangan', 'klinik', 'fotografer', 'kelas')),
  -- Akun DEMO selalu punya sektor; selain DEMO (termasuk null) tidak pernah.
  -- coalesce: tanpa itu demo_role null membuat CHECK bernilai null dan lolos.
  add constraint merchants_demo_sector_role check (coalesce(demo_role = 'DEMO', false) = (demo_sector is not null));

-- Pita "Akun demo" di halaman publik membaca demo_role lewat anon. Nilainya bukan rahasia.
grant select (demo_role) on public.merchants to anon;

insert into public.reserved_usernames (name) values
  ('demo-salon'), ('demo-barbershop'), ('demo-restoran'), ('demo-lapangan'),
  ('demo-klinik'), ('demo-fotografer'), ('demo-kelas')
on conflict (name) do nothing;

-- Badan disalin dari init_schema. Pengecualian satu-satunya: akun DEMO memakai
-- username `demo-<sektornya>`. Kolom demo hanya bisa ditulis service_role,
-- jadi merchant biasa tidak bisa memenuhi syarat ini.
create or replace function public.reject_reserved_username()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.username is not null
     and new.username is distinct from ('demo-' || new.demo_sector)
     and exists (select 1 from public.reserved_usernames r where r.name = new.username)
  then
    raise exception 'Username "%" sudah dipakai sistem', new.username
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Siapkan ulang akun demo: hapus seluruh data operasional dan katalog merchant
-- DEMO dalam satu transaksi, lalu aplikasi menulis ulang preset sektornya.
-- Tetap: merchants, merchant_settings, merchant_themes (ditimpa penyemai),
-- payment_connections dan private.payment_credentials (koneksi sandbox),
-- merchant_profiles dan merchant_onboarding_progress (bukan data operasional).
create or replace function public.reset_demo_merchant(p_merchant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
begin
  if not exists (select 1 from public.merchants m where m.id = p_merchant_id and m.demo_role = 'DEMO') then
    raise exception 'not_demo_merchant' using errcode = 'BK116';
  end if;
  -- Kunci merchant yang sama dengan create_booking dan pembayaran: tidak ada
  -- booking atau pelunasan yang menyelip di tengah penghapusan.
  perform pg_advisory_xact_lock(hashtext(p_merchant_id::text));

  -- Transaksi: invoice dulu (merujuk booking dan pesanan), lalu booking (turunannya
  -- ikut cascade: booking_payments, booking_reminder_prefs, funnel_events,
  -- notification_log, push_subscriptions), lalu pesanan meja (order_items, order_payments).
  delete from public.invoices where merchant_id = p_merchant_id;
  delete from public.bookings where merchant_id = p_merchant_id;
  delete from public.orders where merchant_id = p_merchant_id;
  -- Nomor invoice dan pesanan mulai dari awal lagi.
  delete from public.invoice_counters where merchant_id = p_merchant_id;
  delete from public.order_counters where merchant_id = p_merchant_id;
  delete from public.notification_log where merchant_id = p_merchant_id;
  delete from public.funnel_events where merchant_id = p_merchant_id;
  delete from public.push_subscriptions where merchant_id = p_merchant_id;
  delete from public.booking_reminder_prefs where merchant_id = p_merchant_id;
  delete from public.booking_attempts where merchant_id = p_merchant_id;
  delete from public.event_attempts where merchant_id = p_merchant_id;
  delete from public.order_attempts where merchant_id = p_merchant_id;
  delete from public.voucher_attempts where merchant_id = p_merchant_id;

  -- Katalog: promosi, tautan, iklan, layanan (service_media, court_price_rules,
  -- service_courts ikut cascade), staf (staff_availability), lapangan (court_media),
  -- denah, meja, menu, jam buka, FAQ.
  delete from public.merchant_banners where merchant_id = p_merchant_id;
  delete from public.vouchers where merchant_id = p_merchant_id;
  delete from public.ad_links where merchant_id = p_merchant_id;
  delete from public.merchant_links where merchant_id = p_merchant_id;
  delete from public.merchant_tracking where merchant_id = p_merchant_id;
  delete from public.services where merchant_id = p_merchant_id;
  delete from public.staff where merchant_id = p_merchant_id;
  delete from public.courts where merchant_id = p_merchant_id;
  delete from public.venue_areas where merchant_id = p_merchant_id;
  delete from public.venue_markers where merchant_id = p_merchant_id;
  delete from public.dining_tables where merchant_id = p_merchant_id;
  delete from public.dining_areas where merchant_id = p_merchant_id;
  delete from public.menu_items where merchant_id = p_merchant_id;
  delete from public.menu_categories where merchant_id = p_merchant_id;
  delete from public.availability where merchant_id = p_merchant_id;
  delete from public.merchant_faqs where merchant_id = p_merchant_id;
  delete from public.merchant_invoice_settings where merchant_id = p_merchant_id;
  delete from public.merchant_domains where merchant_id = p_merchant_id;
end;
$$;

revoke execute on function public.reset_demo_merchant(uuid) from public, anon, authenticated;
grant execute on function public.reset_demo_merchant(uuid) to service_role;
