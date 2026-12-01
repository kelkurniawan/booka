-- ===========================================================================
-- Seed uji konkurensi (scripts/concurrency/run.mts). Dijalankan sebagai
-- postgres SETELAH `npm run docker:test` selesai, di atas sisa 99_verify.sql.
-- Merchant memakai id sendiri (awalan c0c0c0c0) supaya tidak mengganggu dan
-- tidak terganggu baris 99_verify. Bisa dijalankan ulang: akun lama dihapus
-- dulu dan semua barisnya ikut terhapus lewat cascade.
--
-- Baris yang bergantung waktu (booking kedaluwarsa, pesanan, kode bayar)
-- dibuat oleh setup tiap skenario, bukan di sini, supaya tidak ikut di-reap
-- skenario sebelumnya.
--
-- M1 STUDIO tanpa staf: layanan NONE, layanan lapangan dua lapangan, voucher.
-- M2 STUDIO dua staf.
-- M3 STUDIO mode AREA, 10 kursi per slot.
-- M4 STUDIO mode TABLE dua meja reservasi, pesan dari meja menyala.
-- M5 STARTER, kuota 10, sudah 9 booking bulan ini.
-- ===========================================================================

delete from auth.users where id in (
  'c0c0c0c0-0000-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000002',
  'c0c0c0c0-0000-0000-0000-000000000003', 'c0c0c0c0-0000-0000-0000-000000000004',
  'c0c0c0c0-0000-0000-0000-000000000005');

insert into auth.users (id, email) values
  ('c0c0c0c0-0000-0000-0000-000000000001', 'konkuren-m1@example.com'),
  ('c0c0c0c0-0000-0000-0000-000000000002', 'konkuren-m2@example.com'),
  ('c0c0c0c0-0000-0000-0000-000000000003', 'konkuren-m3@example.com'),
  ('c0c0c0c0-0000-0000-0000-000000000004', 'konkuren-m4@example.com'),
  ('c0c0c0c0-0000-0000-0000-000000000005', 'konkuren-m5@example.com');

update public.merchants set subscription_tier = 'STUDIO', username = 'konkuren-m' || right(id::text, 1),
  full_name = 'Konkuren ' || right(id::text, 1)
 where id in ('c0c0c0c0-0000-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000002',
              'c0c0c0c0-0000-0000-0000-000000000003', 'c0c0c0c0-0000-0000-0000-000000000004');
update public.merchants set subscription_tier = 'STARTER', username = 'konkuren-m5', full_name = 'Konkuren 5'
 where id = 'c0c0c0c0-0000-0000-0000-000000000005';

-- Buka setiap hari 07.00 sampai 22.00.
insert into public.availability (merchant_id, day_of_week, start_time, end_time)
select m, d, '07:00', '22:00'
  from generate_series(1, 7) d,
       unnest(array['c0c0c0c0-0000-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000002',
                    'c0c0c0c0-0000-0000-0000-000000000003', 'c0c0c0c0-0000-0000-0000-000000000004',
                    'c0c0c0c0-0000-0000-0000-000000000005']::uuid[]) m;

-- Satu koneksi ACTIVE per merchant (pesan meja online dan start_order_payment butuh ini).
insert into public.payment_connections (merchant_id, provider, status)
select id, 'MIDTRANS', 'ACTIVE' from public.merchants where id::text like 'c0c0c0c0-0000-%';

-- Semua metode yang didukung Midtrans, supaya ganti metode (S19, S20) bisa memilih.
update public.merchant_settings
   set payment_methods = '{qris,va_bca,va_bni,va_bri,va_mandiri,va_permata,gopay,shopeepay,card,alfamart,indomaret}'
 where merchant_id = 'c0c0c0c0-0000-0000-0000-000000000001';
update public.merchant_settings set table_mode = 'AREA', seats_per_slot = 10
 where merchant_id = 'c0c0c0c0-0000-0000-0000-000000000003';
update public.merchant_settings set table_mode = 'TABLE'
 where merchant_id = 'c0c0c0c0-0000-0000-0000-000000000004';

insert into public.services (id, merchant_id, name, price, duration_minutes, payment_mode,
  party_min, party_max, seat_duration_minutes, court_unit_minutes, court_max_minutes) values
  ('c0c0c0c0-5e00-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000001', 'Layanan NONE', 100000, 60, 'FULL', null, null, null, null, null),
  ('c0c0c0c0-5e00-0000-0000-000000000002', 'c0c0c0c0-0000-0000-0000-000000000001', 'Sewa lapangan', 100000, 60, 'FULL', null, null, null, 60, 120),
  ('c0c0c0c0-5e00-0000-0000-000000000003', 'c0c0c0c0-0000-0000-0000-000000000002', 'Layanan staf', 100000, 60, 'FULL', null, null, null, null, null),
  ('c0c0c0c0-5e00-0000-0000-000000000004', 'c0c0c0c0-0000-0000-0000-000000000003', 'Reservasi area', 0, 60, 'ON_SITE', 1, 12, 90, null, null),
  ('c0c0c0c0-5e00-0000-0000-000000000005', 'c0c0c0c0-0000-0000-0000-000000000004', 'Reservasi meja', 0, 60, 'ON_SITE', 1, 12, 90, null, null),
  ('c0c0c0c0-5e00-0000-0000-000000000006', 'c0c0c0c0-0000-0000-0000-000000000004', 'Layanan biasa', 100000, 60, 'FULL', null, null, null, null, null),
  ('c0c0c0c0-5e00-0000-0000-000000000007', 'c0c0c0c0-0000-0000-0000-000000000005', 'Layanan STARTER', 100000, 60, 'FULL', null, null, null, null, null);

insert into public.staff (id, merchant_id, name, sort_order) values
  ('c0c0c0c0-57af-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000002', 'Staf A', 0),
  ('c0c0c0c0-57af-0000-0000-000000000002', 'c0c0c0c0-0000-0000-0000-000000000002', 'Staf B', 1);

insert into public.courts (id, merchant_id, name, sort_order) values
  ('c0c0c0c0-c000-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000001', 'Lapangan 1', 1),
  ('c0c0c0c0-c000-0000-0000-000000000002', 'c0c0c0c0-0000-0000-0000-000000000001', 'Lapangan 2', 2);
insert into public.service_courts (service_id, court_id, merchant_id) values
  ('c0c0c0c0-5e00-0000-0000-000000000002', 'c0c0c0c0-c000-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000001'),
  ('c0c0c0c0-5e00-0000-0000-000000000002', 'c0c0c0c0-c000-0000-0000-000000000002', 'c0c0c0c0-0000-0000-0000-000000000001');

-- S6: kuota 3, satu per nomor. S7: satu per nomor tanpa kuota.
insert into public.vouchers (merchant_id, code, kind, value, quota, per_phone_limit) values
  ('c0c0c0c0-0000-0000-0000-000000000001', 'KONKQ3', 'PERCENT', 10, 3, 1),
  ('c0c0c0c0-0000-0000-0000-000000000001', 'KONKP1', 'PERCENT', 10, null, 1);

-- M4: dua meja reservasi (2-4 kursi, tidak bisa digabung) dan 22 meja pesan
-- (tidak bisa direservasi): Q1 sampai Q20 untuk S18, Q21 S12, Q22 S13.
insert into public.dining_areas (id, merchant_id, name) values
  ('c0c0c0c0-a000-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000004', 'Dalam');
insert into public.dining_tables (id, merchant_id, area_id, name, min_seats, max_seats, grid_x, grid_y,
  bookable_online, joinable_with, sort_order) values
  ('c0c0c0c0-7a00-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000004',
   'c0c0c0c0-a000-0000-0000-000000000001', 'T1', 2, 4, 0, 0, true, '{}', 0),
  ('c0c0c0c0-7a00-0000-0000-000000000002', 'c0c0c0c0-0000-0000-0000-000000000004',
   'c0c0c0c0-a000-0000-0000-000000000001', 'T2', 2, 4, 4, 0, true, '{}', 1);
insert into public.dining_tables (merchant_id, area_id, name, min_seats, max_seats, grid_x, grid_y,
  bookable_online, joinable_with, sort_order, qr_token)
select 'c0c0c0c0-0000-0000-0000-000000000004', 'c0c0c0c0-a000-0000-0000-000000000001', 'Q' || g, 1, 4,
       ((g - 1) % 8) * 3, 4 + ((g - 1) / 8) * 3, false, '{}', 10 + g, 'konkuren-q' || g
  from generate_series(1, 22) g;

-- Koneksi ACTIVE dipasang di atas, jadi pesan online boleh menyala (BK101).
update public.merchant_settings set ordering_enabled = true, order_pay_online = true
 where merchant_id = 'c0c0c0c0-0000-0000-0000-000000000004';
insert into public.menu_categories (id, merchant_id, name) values
  ('c0c0c0c0-ca00-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000004', 'Makanan');
insert into public.menu_items (id, merchant_id, category_id, name, price) values
  ('c0c0c0c0-1000-0000-0000-000000000001', 'c0c0c0c0-0000-0000-0000-000000000004',
   'c0c0c0c0-ca00-0000-0000-000000000001', 'Nasi goreng', 10000);

-- M5: 9 booking memegang slot bulan ini, satu di bawah kuota STARTER (10).
insert into public.bookings (merchant_id, service_id, service_name, service_price, duration_minutes,
  start_datetime, end_datetime, customer_name, customer_whatsapp, status, payment_mode,
  amount_due_now, amount_due_on_site)
select 'c0c0c0c0-0000-0000-0000-000000000005', 'c0c0c0c0-5e00-0000-0000-000000000007', 'Layanan STARTER',
       100000, 60, now() + make_interval(days => 90 + g), now() + make_interval(days => 90 + g, mins => 60),
       'Pelanggan lama', '+6285700000' || lpad(g::text, 3, '0'), 'PAID', 'FULL', 100000, 0
  from generate_series(1, 9) g;
