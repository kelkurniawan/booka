-- ===========================================================================
-- Penanda publik akun demo. `demo_role` bocor ke anon: OWNER (akun pemilik)
-- ikut terbaca. Pita "Akun demo" dan sitemap hanya butuh tahu apakah akun DEMO,
-- jadi anon dicabut dari demo_role dan diberi `is_demo` saja.
-- ===========================================================================

revoke select (demo_role) on public.merchants from anon;

-- Generated: tidak bisa ditulis siapa pun, selalu mengikuti demo_role.
alter table public.merchants
  add column is_demo boolean generated always as (coalesce(demo_role = 'DEMO', false)) stored;

grant select (is_demo) on public.merchants to anon;
