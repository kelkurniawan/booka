-- ===========================================================================
-- Pesan dari meja, bagian 2: buat meja sekaligus dan kelola QR.
-- Denah tetap ditulis hanya lewat RPC (lihat 20261120000100).
-- ===========================================================================

-- Meja baru diletakkan di sel 3x3 yang kosong, area "Utama", "Utama 2", dst.
-- bookable_online = false: meja dari fitur ini tidak ikut reservasi online.
create function public.bulk_create_tables(p_count integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := auth.uid();
  v_total integer;
  v_areas integer;
  v_number integer := 0;
  v_made integer := 0;
  v_area uuid;
  v_area_no integer := 1;
  v_area_name text;
  v_cell integer;
  v_x integer;
  v_y integer;
begin
  if v_merchant is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_merchant::text));

  select count(*) into v_total from public.dining_tables where merchant_id = v_merchant;
  if p_count is null or p_count < 1 or v_total + p_count > 100 then
    raise exception 'bulk_tables_limit' using errcode = 'BK100';
  end if;

  while v_made < p_count loop
    v_area_name := case when v_area_no = 1 then 'Utama' else 'Utama ' || v_area_no end;
    select id into v_area from public.dining_areas
      where merchant_id = v_merchant and lower(name) = lower(v_area_name) limit 1;
    if v_area is null then
      select count(*) into v_areas from public.dining_areas where merchant_id = v_merchant;
      if v_areas >= 10 then
        raise exception 'bulk_tables_areas' using errcode = 'BK100';
      end if;
      insert into public.dining_areas (merchant_id, name, sort_order)
        values (v_merchant, v_area_name, v_areas) returning id into v_area;
    end if;

    -- 8 kolom x 7 baris pada grid 24 x 22.
    for v_cell in 0..55 loop
      exit when v_made >= p_count;
      v_x := (v_cell % 8) * 3;
      v_y := (v_cell / 8) * 3;
      continue when exists (
        select 1 from public.dining_tables t
        where t.area_id = v_area
          and t.grid_x < v_x + 3 and t.grid_x + t.grid_w > v_x
          and t.grid_y < v_y + 3 and t.grid_y + t.grid_h > v_y);
      loop
        v_number := v_number + 1;
        exit when not exists (select 1 from public.dining_tables t
          where t.merchant_id = v_merchant and lower(t.name) = 'meja ' || v_number);
      end loop;
      insert into public.dining_tables
        (merchant_id, area_id, name, min_seats, max_seats, grid_x, grid_y, bookable_online, sort_order)
      values (v_merchant, v_area, 'Meja ' || v_number, 1, 4, v_x, v_y, false, v_total + v_made);
      v_made := v_made + 1;
    end loop;
    v_area_no := v_area_no + 1;
  end loop;
  return v_made;
end;
$$;

create function public.set_table_ordering(p_table_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.dining_tables set ordering_active = p_active
    where id = p_table_id and merchant_id = auth.uid();
  if not found then
    raise exception 'table_not_found' using errcode = 'BK099';
  end if;
end;
$$;

create function public.regenerate_table_qr(p_table_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare v_token text := replace(gen_random_uuid()::text, '-', '');
begin
  update public.dining_tables set qr_token = v_token
    where id = p_table_id and merchant_id = auth.uid();
  if not found then
    raise exception 'table_not_found' using errcode = 'BK099';
  end if;
  return v_token;
end;
$$;

revoke execute on function public.bulk_create_tables(integer), public.set_table_ordering(uuid, boolean),
  public.regenerate_table_qr(uuid) from public, anon, authenticated;
grant execute on function public.bulk_create_tables(integer), public.set_table_ordering(uuid, boolean),
  public.regenerate_table_qr(uuid) to authenticated;

notify pgrst, 'reload schema';
