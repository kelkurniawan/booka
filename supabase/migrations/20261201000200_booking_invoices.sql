-- Invoice booking: nomor terbit sekali saat ada pembayaran pertama (PAID dari
-- webhook atau sisa ditandai dibayar di tempat), berbagi urutan
-- invoice_counters dengan invoice pesanan meja. Fungsi pesanan meja tidak diubah.

alter table public.invoices
  alter column order_id drop not null,
  add column booking_id uuid references public.bookings (id) on delete cascade,
  add constraint invoices_one_parent check (num_nonnulls(order_id, booking_id) = 1);
create unique index invoices_booking_key on public.invoices (booking_id) where booking_id is not null;
-- Kolom baru ikut tercakup `grant select on public.invoices to authenticated`
-- (tingkat tabel) dan RLS invoices_read_own; anon tetap tanpa hak apa pun.

-- Nomor berikutnya, logika sama dengan settle_order_payment. Upsert baris
-- penghitung mengunci baris itu sampai commit, jadi dua penerbit bersamaan
-- (pesanan meja atau booking) tidak pernah mendapat nomor yang sama.
create function public.next_invoice_number(p_merchant uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period text := to_char(now() at time zone 'Asia/Jakarta', 'YYYYMM');
  v_prefix text;
  v_seq integer;
begin
  select number_prefix into v_prefix from public.merchant_invoice_settings where merchant_id = p_merchant;
  insert into public.invoice_counters as c (merchant_id, period, last) values (p_merchant, v_period, 1)
    on conflict (merchant_id, period) do update set last = c.last + 1
    returning c.last into v_seq;
  return coalesce(v_prefix, 'INV') || '-' || v_period || '-'
    || lpad(v_seq::text, greatest(4, char_length(v_seq::text)), '0');
end;
$$;

-- Identitas penjual untuk disalin ke baris invoice, sama dengan settle_order_payment.
create function public.invoice_seller(p_merchant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg record;
  v_name text;
  v_logo text;
begin
  select * into v_cfg from public.merchant_invoice_settings where merchant_id = p_merchant;
  select coalesce(v_cfg.business_name, m.full_name, m.username, 'Merchant') into v_name
    from public.merchants m where m.id = p_merchant;
  if coalesce(v_cfg.show_logo, true) then
    select t.logo_path into v_logo from public.merchant_themes t where t.merchant_id = p_merchant;
  end if;
  return jsonb_build_object('name', v_name, 'address', v_cfg.address, 'contact', v_cfg.contact,
    'tax_id', v_cfg.tax_id, 'footer_note', v_cfg.footer_note, 'logo_path', v_logo);
end;
$$;

-- Idempoten: invoice yang sudah ada dikembalikan; booking yang belum pernah
-- dibayar mendapat null (dokumennya "Tagihan" tanpa nomor). Booking yang
-- dibayar sebelum fitur ini ada mendapat nomor saat pertama kali dibuka.
create function public.issue_booking_invoice(p_booking_id uuid)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking record;
  v_invoice public.invoices;
begin
  -- Kunci baris booking: penerbit bersamaan untuk booking yang sama antre di sini.
  select id, merchant_id, status, paid_on_site_at into v_booking
    from public.bookings where id = p_booking_id for update;
  -- auth.uid() null = service_role (webhook, halaman pelanggan lewat token).
  if not found or (v_uid is not null and v_uid <> v_booking.merchant_id) then
    raise exception 'booking_not_found' using errcode = 'BK103';
  end if;

  select * into v_invoice from public.invoices where booking_id = p_booking_id;
  if found then
    return v_invoice;
  end if;
  if v_booking.status <> 'PAID' and v_booking.paid_on_site_at is null then
    return null;
  end if;

  -- Identitas disalin: mengubah pengaturan tidak mengubah invoice lama.
  insert into public.invoices (merchant_id, booking_id, number, seller)
  values (v_booking.merchant_id, p_booking_id,
    public.next_invoice_number(v_booking.merchant_id), public.invoice_seller(v_booking.merchant_id))
  returning * into v_invoice;
  return v_invoice;
end;
$$;

-- Gagal menerbitkan tidak boleh membatalkan PAID dari webhook: pelanggan
-- sudah membayar dan tidak bisa memperbaiki apa pun, sedangkan rollback
-- membuat gateway retry tanpa akhir. Invoice terbit nanti saat dibuka.
create function public.bookings_issue_invoice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.issue_booking_invoice(new.id);
  exception when others then
    raise warning 'issue_booking_invoice gagal untuk booking %: % %', new.id, sqlstate, sqlerrm;
  end;
  return null;
end;
$$;

create trigger bookings_issue_invoice
  after update of status, paid_on_site_at on public.bookings
  for each row
  when ((new.status = 'PAID' and old.status is distinct from 'PAID')
     or (new.paid_on_site_at is not null and old.paid_on_site_at is null))
  execute function public.bookings_issue_invoice();

revoke execute on function
  public.next_invoice_number(uuid),
  public.invoice_seller(uuid),
  public.issue_booking_invoice(uuid),
  public.bookings_issue_invoice()
from public, anon, authenticated;
grant execute on function public.issue_booking_invoice(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
