-- rls_auto_enable() dibuat dashboard Supabase (fitur aktifkan RLS otomatis), bukan
-- migration kita: fungsi event trigger SECURITY DEFINER milik postgres yang masih
-- bisa dieksekusi anon dan authenticated (peringatan advisor). Event trigger tidak
-- butuh hak EXECUTE pemanggil, jadi pencabutan ini tidak mematikannya. Bila fungsi
-- itu tidak ada (lokal, harness uji), migration ini tidak melakukan apa-apa.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;
