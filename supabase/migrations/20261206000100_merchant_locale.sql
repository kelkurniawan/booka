-- Bahasa dashboard merchant. Null = belum memilih (dashboard mengikuti bahasa
-- pengunjung dari proxy). Baris yang sudah ada dikunci ke 'id', bahasa mereka
-- sebelum fitur ini. Authenticated sudah punya select tabel penuh; update tetap
-- per kolom, jadi hanya `locale` yang ditambahkan. Anon tidak membacanya.

alter table public.merchants add column locale text;

update public.merchants set locale = 'id';

alter table public.merchants
  add constraint merchants_locale_check check (locale in ('id', 'en', 'zh', 'ja'));

grant update (locale) on public.merchants to authenticated;

notify pgrst, 'reload schema';
