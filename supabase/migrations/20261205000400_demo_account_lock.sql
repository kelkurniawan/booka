-- ===========================================================================
-- Username akun demo hanya bisa diganti service_role (BK118, DECISIONS #49).
--
-- Penjaga di aksi server (demoAccountGuard) bisa dilewati: sesi demo memegang JWT
-- authenticated dan bisa memanggil PostgREST langsung (`update merchants set
-- username`) atau RPC ber-SECURITY DEFINER seperti complete_onboarding. Trigger ini
-- menegakkannya di lapisan data. Peran dibaca dari JWT (auth.role(), tetap benar di
-- dalam fungsi SECURITY DEFINER) dan dari current_user (SET ROLE langsung). service_role
-- (panel pemilik) dan postgres (migration) tidak tersentuh.
-- ===========================================================================

create or replace function public.reject_demo_username_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.demo_role = 'DEMO'
     and new.username is distinct from old.username
     and (coalesce(auth.role(), '') in ('anon', 'authenticated') or current_user in ('anon', 'authenticated'))
  then
    raise exception 'demo_account_locked' using errcode = 'BK118';
  end if;
  return new;
end;
$$;

revoke execute on function public.reject_demo_username_change() from public, anon, authenticated;

create trigger merchants_reject_demo_username_change
  before update of username on public.merchants
  for each row execute function public.reject_demo_username_change();
