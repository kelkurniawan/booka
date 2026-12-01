-- Hak INSERT merchants per kolom (temuan L1, docs/superpowers/security/2026-12-01-code-review.md).
--
-- `grant insert on public.merchants to authenticated` di init_schema berlaku
-- untuk semua kolom, termasuk `subscription_tier` dan
-- `active_payment_provider`. Policy `merchants_insert_own` hanya memeriksa
-- `auth.uid() = id`, jadi bila trigger `handle_new_user` gagal atau berubah,
-- user bisa menyisipkan barisnya sendiri dengan tier STUDIO.
--
-- Satu-satunya penulis INSERT sebagai authenticated adalah
-- `complete_onboarding` (security invoker, 20261126001000_onboarding_court.sql)
-- saat baris merchant belum ada: (id, full_name, username, whatsapp_number,
-- onboarded_at). `handle_new_user` dan backfill berjalan sebagai pemilik
-- fungsi/migration, tidak bergantung pada grant ini. Kode app tidak pernah
-- insert/upsert ke merchants.
--
-- Hak tingkat tabel tidak bisa dipreteli per kolom, jadi dicabut utuh lalu
-- diberi per kolom. Policy RLS tidak berubah. Hak UPDATE sudah per kolom
-- sejak init_schema dan tidak memuat kedua kolom itu.
revoke insert on public.merchants from authenticated;
grant insert (id, full_name, username, whatsapp_number, onboarded_at)
  on public.merchants to authenticated;
