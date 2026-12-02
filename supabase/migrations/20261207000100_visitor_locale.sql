-- ===========================================================================
-- Bahasa pengunjung (rilis 2, DECISIONS #50 butir 11): username `en`
-- dicadangkan untuk landing English `/en`, dan bahasa halaman pemesan disimpan
-- di bookings.locale/orders.locale untuk notifikasi pelanggan. Null = pesanan
-- lama atau booking manual merchant (notifikasi memakai Indonesia).
-- ===========================================================================

do $$
begin
  if exists (select 1 from public.merchants where username = 'en') then
    raise exception 'Merchant dengan username en sudah ada. Ganti username-nya dulu sebelum migration ini dijalankan, kalau tidak akun itu terkunci.';
  end if;
end $$;

insert into public.reserved_usernames (name) values ('en')
on conflict (name) do nothing;

-- Tabel lama: authenticated membaca lewat select tingkat tabel (RLS per
-- merchant), tanpa grant update; anon tanpa hak kolom. Hanya RPC yang menulis.
alter table public.bookings add column locale text
  constraint bookings_locale_check check (locale in ('id', 'en'));
alter table public.orders add column locale text
  constraint orders_locale_check check (locale in ('id', 'en'));

-- Tanda tangan berubah: buang yang lama supaya tidak ada dua overload.
drop function public.create_booking(uuid, uuid, timestamptz, text, text, uuid, boolean, public.booking_source, text, integer, uuid, uuid, text,
  uuid, uuid, text, text, text, text, uuid, integer, uuid);
drop function public.create_table_order(text, uuid, jsonb, text, text, public.order_payment_method, bigint);

-- create_booking: disalin dari 20261204000300; hanya p_locale dan kolom insert locale.
create function public.create_booking(
  p_merchant_id uuid,
  p_service_id uuid,
  p_start_datetime timestamptz,
  p_customer_name text,
  p_customer_whatsapp text,
  p_staff_id uuid default null,
  -- false bila merchant tidak punya koneksi payment ACTIVE.
  p_can_charge boolean default true,
  p_source public.booking_source default 'ONLINE',
  -- Null atau kosong = tanpa voucher. Diabaikan untuk MANUAL.
  p_voucher_code text default null,
  -- Wajib bila layanan punya party_max; diabaikan (null) bila tidak.
  p_party_size integer default null,
  -- Hanya untuk layanan reservasi di mode TABLE.
  p_area_id uuid default null,
  p_table_id uuid default null,
  p_customer_note text default null,
  -- Atribusi dari sessionStorage tab. Diabaikan selain ONLINE. ad_link milik
  -- merchant lain menjadi null; UTM dipotong 64, referrer_host disaring jadi host.
  p_session_id uuid default null,
  p_ad_link_id uuid default null,
  p_utm_source text default null,
  p_utm_medium text default null,
  p_utm_campaign text default null,
  p_referrer_host text default null,
  -- Hanya layanan sewa lapangan; diabaikan untuk layanan lain. Null = "Mana saja".
  p_court_id uuid default null,
  -- Lama main layanan sewa (wajib untuk layanan sewa, BK071).
  p_duration_minutes integer default null,
  -- Header Idempotency-Key dari klien. Kunci sama dalam 24 jam = baris lama.
  p_idempotency_key uuid default null,
  -- Bahasa halaman pemesan. Selain id/en disimpan null, bukan galat: nilai kiriman
  -- pengunjung tidak boleh menggagalkan booking.
  p_locale text default null
)
returns setof public.bookings
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  v_service record;
  v_end_datetime timestamptz;
  v_day_of_week integer;
  v_start_time time;
  v_end_time time;
  v_uses_staff boolean;
  v_staff_id uuid;
  v_staff_name text;
  v_allow_pay_on_site boolean;
  v_auto_confirm_on_site boolean;
  v_max_active_per_phone integer;
  v_deposit_after_no_show boolean;
  v_mode public.payment_mode;
  v_due_now numeric(12, 2);
  v_status public.booking_status;
  v_expires_at timestamptz;
  v_active integer;
  v_voucher record;
  -- Record yang belum diisi tidak bisa dibaca kolomnya, jadi salinan skalar untuk insert.
  v_voucher_id uuid;
  v_voucher_code text;
  v_discount numeric(12, 2) := 0;
  v_price numeric(12, 2);
  v_table_mode public.table_mode;
  v_seats_per_slot integer;
  v_party integer;
  v_seat boolean;
  v_duration integer;
  v_capacity_mode public.table_mode := 'NONE';
  v_area_id uuid;
  v_table_id uuid;
  v_joined_table_id uuid;
  v_table_label text;
  v_booking public.bookings;
  v_court boolean;
  v_court_id uuid;
  v_court_name text;
  -- Harga sebelum diskon: court_price untuk sewa, services.price selain itu.
  v_base_price numeric(12, 2);
begin
  perform pg_advisory_xact_lock(hashtext(p_merchant_id::text));

  -- Sesudah kunci merchant: percobaan ulang dengan kunci sama terserialisasi
  -- dan mendapat baris pertama apa adanya, tanpa reap atau validasi ulang.
  if p_idempotency_key is not null then
    select * into v_booking
      from public.bookings b
      where b.merchant_id = p_merchant_id
        and b.idempotency_key = p_idempotency_key
        and b.created_at > now() - interval '24 hours';
    if found then
      return next v_booking;
      return;
    end if;
  end if;

  p_source := coalesce(p_source, 'ONLINE');

  perform public.reap_expired_bookings_for(p_merchant_id);

  if p_start_datetime <= now() then
    raise exception 'Jam tersebut sudah lewat' using errcode = 'P0006';
  end if;

  select s.name, s.price, s.duration_minutes, s.is_active,
         s.payment_mode, s.deposit_type, s.deposit_value,
         s.party_min, s.party_max, s.seat_duration_minutes,
         s.court_unit_minutes, s.court_max_minutes
    into v_service
    from public.services s
    where s.id = p_service_id
      and s.merchant_id = p_merchant_id;

  if not found then
    raise exception 'Layanan tidak ditemukan' using errcode = 'P0005';
  end if;

  if not v_service.is_active then
    raise exception 'Layanan sudah tidak aktif' using errcode = 'P0005';
  end if;

  if v_service.party_max is not null then
    if p_party_size is null or p_party_size not between v_service.party_min and v_service.party_max then
      raise exception 'Jumlah tamu di luar rentang layanan' using errcode = 'BK063';
    end if;
    v_party := p_party_size;
  end if;

  -- Tidak ada baris = mode NONE (fitur restoran mati).
  select ms.table_mode, ms.seats_per_slot into v_table_mode, v_seats_per_slot
    from public.merchant_settings ms
    where ms.merchant_id = p_merchant_id;
  v_table_mode := coalesce(v_table_mode, 'NONE');
  v_seat := v_table_mode <> 'NONE' and v_service.seat_duration_minutes is not null;
  v_duration := case when v_seat then v_service.seat_duration_minutes else v_service.duration_minutes end;

  -- Layanan sewa (court_unit_minutes terisi, tidak pernah reservasi kursi):
  -- lama main dari pemanggil, harga dari court_price. Selain itu p_court_id
  -- dan p_duration_minutes diabaikan.
  v_court := v_service.court_unit_minutes is not null;
  if v_court then
    if p_duration_minutes is null
       or p_duration_minutes % v_service.court_unit_minutes <> 0
       or p_duration_minutes not between v_service.duration_minutes and v_service.court_max_minutes then
      raise exception 'Lama main tidak valid' using errcode = 'BK071';
    end if;
    v_duration := p_duration_minutes;
    v_base_price := public.court_price(p_service_id, p_start_datetime, v_duration);
  else
    v_base_price := v_service.price;
  end if;

  if p_source = 'MANUAL' then
    -- Dicatat merchant sendiri: bayar di tempat, langsung terkonfirmasi,
    -- tanpa koneksi payment (BK021) dan tanpa batas per nomor (BK020).
    -- Booking manual tidak pernah memakai voucher (Keputusan 6).
    v_price := v_base_price;
    v_mode := 'ON_SITE';
    v_due_now := 0;
    v_status := 'CONFIRMED';
    v_expires_at := now() + interval '15 minutes';

    -- Dihitung di bawah advisory lock supaya dua panggilan serentak tidak
    -- sama-sama lolos. Semua status, termasuk CANCELLED: batal lalu buat
    -- ulang tetap terhitung.
    if (select count(*) from public.bookings b
        where b.merchant_id = p_merchant_id
          and b.source = 'MANUAL'
          and b.created_at > now() - interval '24 hours') >= 50 then
      raise exception 'Batas booking manual harian tercapai' using errcode = 'BK035';
    end if;
  else
    -- Sesudah advisory lock dan reap_expired_bookings_for di atas: hitungan
    -- kuota dan per nomor di evaluate_voucher terserialisasi (Keputusan 2).
    if nullif(btrim(p_voucher_code), '') is not null then
      select * into v_voucher
        from public.evaluate_voucher(p_merchant_id, p_voucher_code, p_service_id, p_customer_whatsapp, v_base_price);

      -- Pesan sama dengan src/lib/booking/errors.ts.
      if v_voucher.reason is not null then
        raise exception '%', case v_voucher.reason
            when 'BK050' then 'Kode voucher tidak ditemukan atau sudah tidak berlaku.'
            when 'BK051' then 'Voucher ini belum berlaku atau sudah berakhir.'
            when 'BK052' then 'Kuota voucher ini sudah habis.'
            when 'BK053' then 'Nomor WhatsApp ini sudah memakai voucher ini.'
            when 'BK054' then 'Harga layanan belum memenuhi minimal transaksi voucher ini.'
            when 'BK055' then 'Voucher ini tidak berlaku untuk layanan yang dipilih.'
            when 'BK056' then 'Voucher ini khusus pelanggan baru.'
            else 'Layanan tidak ditemukan' end
          using errcode = v_voucher.reason;
      end if;

      v_voucher_id := v_voucher.voucher_id;
      v_voucher_code := v_voucher.code;
      v_discount := v_voucher.discount;
    end if;

    v_price := v_base_price - v_discount;

    select ms.allow_pay_on_site, ms.auto_confirm_on_site, ms.max_active_per_phone, ms.deposit_after_no_show
      into v_allow_pay_on_site, v_auto_confirm_on_site, v_max_active_per_phone, v_deposit_after_no_show
      from public.merchant_settings ms
      where ms.merchant_id = p_merchant_id;

    if not found then
      -- Default Keputusan 5, sama dengan default kolom merchant_settings.
      v_allow_pay_on_site := true;
      v_auto_confirm_on_site := true;
      v_max_active_per_phone := 2;
      v_deposit_after_no_show := false;
    end if;

    v_mode := v_service.payment_mode;
    if v_mode = 'ON_SITE' and (
         not v_allow_pay_on_site
         or (v_deposit_after_no_show and exists (
               select 1 from public.bookings b
               where b.merchant_id = p_merchant_id
                 and b.customer_whatsapp = p_customer_whatsapp
                 and b.no_show_at is not null))
       ) then
      v_mode := 'FULL';
    end if;

    v_due_now := case
      when v_mode = 'ON_SITE' then 0
      when v_mode in ('DEPOSIT', 'REQUEST') and v_service.deposit_type = 'PERCENT'
        then round(v_price * v_service.deposit_value / 100.0)
      when v_mode in ('DEPOSIT', 'REQUEST') and v_service.deposit_type = 'FIXED'
        then least(v_service.deposit_value, v_price)
      else v_price
    end;

    -- Minimum QRIS: DP (DEPOSIT, atau REQUEST ber-DP) tidak boleh di bawah
    -- 1500 kecuali harga itu sendiri lebih kecil (lalu ditolak BK022 di bawah).
    if v_price > 0 and v_service.deposit_type is not null
       and v_mode in ('DEPOSIT', 'REQUEST') then
      v_due_now := greatest(v_due_now, least(v_price, 1500));
    end if;

    v_status := case
      when v_mode in ('FULL', 'DEPOSIT') then 'PENDING'
      when v_mode = 'ON_SITE' and v_auto_confirm_on_site then 'CONFIRMED'
      else 'REQUESTED'
    end;

    -- Layanan gratis tidak pernah ditagih: langsung terkonfirmasi, tanpa
    -- koneksi payment (BK021 di bawah memeriksa status yang sudah final).
    if v_status = 'PENDING' and v_due_now = 0 then
      v_status := 'CONFIRMED';
    end if;

    -- MIN_ONLINE_CHARGE = 1500 Rupiah, sama dengan src/lib/booking/payment-mode.ts.
    -- Batas minimum QR Xendit; Zod menolak harga 1..1499 untuk layanan baru,
    -- ini menjaga layanan lama yang dibuat sebelum aturan itu.
    -- Juga REQUESTED: persetujuan mengubahnya ke PENDING dengan nominal yang sama.
    if v_due_now > 0 and v_due_now < 1500 then
      raise exception 'Nominal terlalu kecil untuk QRIS' using errcode = 'BK022';
    end if;

    -- Selain REQUESTED: sama dengan default kolom bookings.expires_at.
    v_expires_at := case when v_status = 'REQUESTED'
      then least(now() + interval '24 hours', p_start_datetime)
      else now() + interval '15 minutes' end;

    -- `is not true`: NULL diperlakukan sebagai tidak bisa menagih.
    if (v_status = 'PENDING' or v_due_now > 0) and p_can_charge is not true then
      raise exception 'Merchant belum mengaktifkan pembayaran' using errcode = 'BK021';
    end if;

    -- Batas per nomor untuk semua booking yang memegang slot tanpa bayar
    -- online: ON_SITE, REQUEST, dan booking gratis (bayar sekarang 0).
    if (v_mode in ('ON_SITE', 'REQUEST') or v_due_now = 0) and v_max_active_per_phone is not null then
      select count(*) into v_active
        from public.bookings b
        where b.merchant_id = p_merchant_id
          and b.customer_whatsapp = p_customer_whatsapp
          and public.booking_holds_slot(b.status, b.expires_at)
          and b.end_datetime > now();

      if v_active >= v_max_active_per_phone then
        raise exception 'Nomor ini sudah mencapai batas booking aktif' using errcode = 'BK020';
      end if;
    end if;
  end if;

  v_end_datetime := p_start_datetime + (v_duration || ' minutes')::interval;
  v_day_of_week := extract(isodow from (p_start_datetime at time zone 'Asia/Jakarta'));
  v_start_time := (p_start_datetime at time zone 'Asia/Jakarta')::time;
  v_end_time := (v_end_datetime at time zone 'Asia/Jakarta')::time;

  select m.subscription_tier = 'STUDIO'
         and exists (
           select 1 from public.staff st
           where st.merchant_id = p_merchant_id and st.is_active
         )
    into v_uses_staff
    from public.merchants m
    where m.id = p_merchant_id;

  -- Sewa lapangan tidak memakai staf; jam dan grid lewat court_slot_fits.
  if v_court then
    if not public.court_slot_fits(p_merchant_id, p_start_datetime, v_duration, v_service.court_unit_minutes) then
      raise exception 'Slot % (WIB) di luar jam kerja atau grid lapangan', v_start_time using errcode = 'BK001';
    end if;
  -- Reservasi tidak memakai staf: jam kerja = jam usaha (Keputusan 10).
  elsif coalesce(v_uses_staff, false) and not v_seat then
    if p_staff_id is not null then
      select st.id, st.name into v_staff_id, v_staff_name
        from public.staff st
        where st.id = p_staff_id
          and st.merchant_id = p_merchant_id
          and st.is_active;

      if v_staff_id is null then
        raise exception 'Staf tidak tersedia' using errcode = 'BK003';
      end if;

      if not public.slot_within_hours(p_merchant_id, v_staff_id, v_day_of_week, v_start_time, v_end_time) then
        raise exception 'Slot di luar jam kerja staf' using errcode = 'BK001';
      end if;
      -- Bentrok dengan booking lain staf ini ditangkap bookings_no_overlap.
    else
      select st.id, st.name into v_staff_id, v_staff_name
        from public.staff st
        where st.merchant_id = p_merchant_id
          and st.is_active
          and public.slot_within_hours(p_merchant_id, st.id, v_day_of_week, v_start_time, v_end_time)
          and not exists (
            select 1 from public.bookings b
            where b.merchant_id = p_merchant_id
              and b.staff_id = st.id
              and public.booking_holds_slot(b.status, b.expires_at)
              and tstzrange(b.start_datetime, b.end_datetime, '[)')
                  && tstzrange(p_start_datetime, v_end_datetime, '[)')
          )
        order by st.sort_order, st.created_at
        limit 1;

      if v_staff_id is null then
        raise exception 'Tidak ada staf yang kosong di jam ini' using errcode = 'BK002';
      end if;
    end if;
  else
    if not public.slot_within_hours(p_merchant_id, null, v_day_of_week, v_start_time, v_end_time) then
      raise exception 'Slot % - % (WIB) di luar jam kerja merchant', v_start_time, v_end_time
        using errcode = 'BK001';
    end if;
  end if;

  -- Lapangan dipilih sesudah kunci merchant dan reap di atas, jadi dua
  -- pelanggan yang berebut lapangan terakhir terserialisasi: yang kedua
  -- melihat baris yang sudah di-commit pertama. bookings_court_no_overlap
  -- tetap menjadi jaring terakhir.
  if v_court then
    select p.court_id, p.court_name into v_court_id, v_court_name
      from public.pick_court(p_merchant_id, p_service_id, p_start_datetime, v_end_datetime, p_court_id, null) p;
    if p_court_id is not null and v_court_id is distinct from p_court_id then
      raise exception 'Lapangan yang dipilih tidak tersedia' using errcode = 'BK070';
    elsif v_court_id is null then
      raise exception 'Tidak ada lapangan kosong di jam ini' using errcode = 'BK072';
    end if;
  end if;

  -- Sesudah kunci merchant dan reap di atas, jadi dua pelanggan yang berebut
  -- kursi atau meja terakhir terserialisasi (Keputusan 6).
  if v_seat then
    v_capacity_mode := v_table_mode;

    if v_table_mode = 'AREA' then
      if v_party + public.seats_in_use(p_merchant_id, p_start_datetime, v_end_datetime, null) > v_seats_per_slot then
        raise exception 'Kapasitas di jam ini sudah penuh' using errcode = 'BK060';
      end if;
    else
      select p.table_id, p.joined_table_id, p.area_id, p.table_label
        into v_table_id, v_joined_table_id, v_area_id, v_table_label
        from public.pick_dining_tables(p_merchant_id, p_start_datetime, v_end_datetime, v_party,
                                       p_area_id, p_table_id, p_source = 'ONLINE', null) p;

      if not found then
        if p_table_id is not null then
          raise exception 'Meja yang dipilih tidak tersedia' using errcode = 'BK061';
        end if;
        raise exception 'Kapasitas di jam ini sudah penuh' using errcode = 'BK060';
      end if;
    end if;
  end if;

  -- Atribusi hanya untuk booking ONLINE: MANUAL tidak pernah masuk funnel.
  if p_source = 'ONLINE' then
    if p_ad_link_id is not null and not exists (
         select 1 from public.ad_links l where l.id = p_ad_link_id and l.merchant_id = p_merchant_id) then
      p_ad_link_id := null;
    end if;
    p_utm_source := left(nullif(btrim(p_utm_source), ''), 64);
    p_utm_medium := left(nullif(btrim(p_utm_medium), ''), 64);
    p_utm_campaign := left(nullif(btrim(p_utm_campaign), ''), 64);
    -- Hanya host: skema, port, path, dan query dibuang (token tidak boleh ikut).
    p_referrer_host := left(substring(regexp_replace(lower(btrim(p_referrer_host)), '^[a-z][a-z0-9+.-]*://', '')
                                      from '^[a-z0-9.-]+'), 100);
  else
    p_session_id := null;
    p_ad_link_id := null;
    p_utm_source := null;
    p_utm_medium := null;
    p_utm_campaign := null;
    p_referrer_host := null;
  end if;

  insert into public.bookings (
    merchant_id, service_id, service_name, service_price, duration_minutes,
    start_datetime, end_datetime, customer_name, customer_whatsapp,
    staff_id, staff_name,
    payment_mode, amount_due_now, amount_due_on_site, status, expires_at, source,
    voucher_id, voucher_code, discount_amount,
    party_size, area_id, table_id, joined_table_id, table_label, customer_note, capacity_mode,
    session_id, ad_link_id, utm_source, utm_medium, utm_campaign, referrer_host,
    court_id, court_name, idempotency_key, locale
  )
  values (
    p_merchant_id, p_service_id, v_service.name, v_base_price, v_duration,
    p_start_datetime, v_end_datetime, p_customer_name, p_customer_whatsapp,
    v_staff_id, v_staff_name,
    v_mode, v_due_now, v_price - v_due_now, v_status, v_expires_at, p_source,
    v_voucher_id, v_voucher_code, v_discount,
    v_party, v_area_id, v_table_id, v_joined_table_id, v_table_label,
    nullif(btrim(p_customer_note), ''), v_capacity_mode,
    p_session_id, p_ad_link_id, p_utm_source, p_utm_medium, p_utm_campaign, p_referrer_host,
    v_court_id, v_court_name, p_idempotency_key,
    case when p_locale in ('id', 'en') then p_locale end
  )
  returning * into v_booking;

  -- BOOKED hanya bila ada sesi: Booking dibuat tidak melebihi Kunjungan.
  if v_booking.session_id is not null then
    insert into public.funnel_events (
      merchant_id, session_id, kind, ad_link_id, utm_source, utm_medium, utm_campaign,
      referrer_host, service_id, booking_id
    )
    values (
      v_booking.merchant_id, v_booking.session_id, 'BOOKED', v_booking.ad_link_id, v_booking.utm_source,
      v_booking.utm_medium, v_booking.utm_campaign, v_booking.referrer_host, v_booking.service_id, v_booking.id
    );
  end if;

  return next v_booking;
end;
$$;

revoke execute on function public.create_booking(uuid, uuid, timestamptz, text, text, uuid, boolean, public.booking_source, text, integer, uuid, uuid, text,
  uuid, uuid, text, text, text, text, uuid, integer, uuid, text)
  from public, anon, authenticated;
grant execute on function public.create_booking(uuid, uuid, timestamptz, text, text, uuid, boolean, public.booking_source, text, integer, uuid, uuid, text,
  uuid, uuid, text, text, text, text, uuid, integer, uuid, text)
  to service_role;

-- create_table_order: disalin dari 20261130000300; hanya p_locale, kolom insert
-- locale, dan lock_timeout (dulu dipasang lewat ALTER di 20261204000400).
create function public.create_table_order(
  p_qr_token text,
  p_key uuid,
  p_items jsonb,
  p_customer_name text,
  p_note text,
  p_method public.order_payment_method,
  p_expected_total bigint,
  -- Sama dengan create_booking: selain id/en disimpan null.
  p_locale text default null
)
returns table (order_id uuid, access_token text)
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
#variable_conflict use_column
declare
  v_table record;
  v_settings record;
  v_order uuid;
  v_token text;
  v_lines integer;
  v_subtotal bigint;
  v_tax record;
  v_rate numeric;
  v_day date := (now() at time zone 'Asia/Jakarta')::date;
  v_seq integer;
  v_name text := btrim(coalesce(p_customer_name, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select t.id, t.merchant_id, t.name, t.ordering_active, m.subscription_tier
    into v_table
    from public.dining_tables t
    join public.merchants m on m.id = t.merchant_id
   where t.qr_token = p_qr_token;
  if not found then
    raise exception 'qr_not_found' using errcode = 'BK099';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_table.merchant_id::text));
  perform public.expire_table_orders(v_table.merchant_id);

  -- Kirim ulang (ketuk dua kali, jaringan putus) mengembalikan pesanan lama.
  select o.id, o.access_token into v_order, v_token from public.orders o
   where o.merchant_id = v_table.merchant_id and o.idempotency_key = p_key;
  if found then
    return query select v_order, v_token;
    return;
  end if;

  select * into v_settings from public.merchant_settings s where s.merchant_id = v_table.merchant_id;
  if not found or not v_settings.ordering_enabled or not v_table.ordering_active
     or v_table.subscription_tier = 'STARTER' then
    raise exception 'ordering_closed' using errcode = 'BK090';
  end if;

  if p_method is null
     or (p_method = 'CASHIER' and not v_settings.order_pay_cashier)
     or (p_method = 'ONLINE' and (not v_settings.order_pay_online or not exists (
           select 1 from public.payment_connections c
           where c.merchant_id = v_table.merchant_id and c.status = 'ACTIVE'))) then
    raise exception 'payment_method_unavailable' using errcode = 'BK094';
  end if;

  if p_key is null or char_length(v_name) not between 1 and 60 or char_length(coalesce(v_note, '')) > 300
     or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'invalid_order' using errcode = 'BK092';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e ->> 'id', '') !~ '^[0-9a-fA-F-]{36}$'
       or coalesce(e ->> 'qty', '') !~ '^[0-9]{1,2}$'
       or char_length(coalesce(e ->> 'note', '')) > 120
  ) then
    raise exception 'invalid_order' using errcode = 'BK092';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e where (e ->> 'qty')::integer not between 1 and 50) then
    raise exception 'invalid_order' using errcode = 'BK092';
  end if;

  if (select count(*) from public.orders o
       where o.table_id = v_table.id and o.payment_state = 'UNPAID' and o.status <> 'CANCELLED') >= 5 then
    raise exception 'table_order_limit' using errcode = 'BK093';
  end if;

  select count(i.id), sum(i.price::bigint * (e ->> 'qty')::integer)
    into v_lines, v_subtotal
    from jsonb_array_elements(p_items) e
    left join public.menu_items i
      on i.id = (e ->> 'id')::uuid and i.merchant_id = v_table.merchant_id and i.is_available;
  if v_lines <> jsonb_array_length(p_items) then
    raise exception 'item_unavailable' using errcode = 'BK091';
  end if;

  v_rate := case when v_settings.order_tax_enabled then v_settings.order_tax_rate end;
  select * into v_tax from public.order_tax(v_subtotal, v_rate,
    v_settings.order_tax_enabled and v_settings.order_tax_inclusive);
  if p_expected_total is distinct from v_tax.total then
    raise exception 'total_changed' using errcode = 'BK095';
  end if;

  insert into public.order_counters as c (merchant_id, day, last) values (v_table.merchant_id, v_day, 1)
    on conflict (merchant_id, day) do update set last = c.last + 1
    returning c.last into v_seq;

  insert into public.orders as o (merchant_id, table_id, table_label, code, idempotency_key, customer_name,
    note, payment_method, subtotal, tax_name, tax_rate, tax_inclusive, tax_amount, total, expires_at, locale)
  values (v_table.merchant_id, v_table.id, v_table.name,
    'A' || lpad(v_seq::text, greatest(3, char_length(v_seq::text)), '0'), p_key, v_name, v_note, p_method,
    v_subtotal,
    case when v_rate is not null then v_settings.order_tax_name end,
    v_rate,
    v_rate is not null and v_settings.order_tax_inclusive,
    v_tax.tax, v_tax.total,
    case when p_method = 'ONLINE' then now() + interval '30 minutes' end,
    case when p_locale in ('id', 'en') then p_locale end)
  returning o.id, o.access_token into v_order, v_token;

  insert into public.order_items (merchant_id, order_id, menu_item_id, name, unit_price, qty, note, position)
  select v_table.merchant_id, v_order, i.id, i.name, i.price, (e.value ->> 'qty')::smallint,
         nullif(btrim(coalesce(e.value ->> 'note', '')), ''), e.ordinality::smallint
    from jsonb_array_elements(p_items) with ordinality e
    join public.menu_items i on i.id = (e.value ->> 'id')::uuid;

  return query select v_order, v_token;
end;
$$;

revoke execute on function public.create_table_order(text, uuid, jsonb, text, text, public.order_payment_method, bigint, text)
  from public, anon, authenticated;
grant execute on function public.create_table_order(text, uuid, jsonb, text, text, public.order_payment_method, bigint, text)
  to service_role;

notify pgrst, 'reload schema';
