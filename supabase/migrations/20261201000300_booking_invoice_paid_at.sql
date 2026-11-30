-- Perbaikan issue_booking_invoice (badan disalin dari 20261201000200):
-- 1. Booking yang sudah dibayar lalu dibatalkan tetap mendapat invoice. paid_at
--    hanya ditulis webhook dan tidak dihapus pembatalan, jadi menjadi bukti bayar.
-- 2. JWT authenticated tanpa sub ditolak, bukan diperlakukan seperti service_role.
-- 3. Filter pemilik ada di select berkunci: pengguna lain tidak bisa mengunci booking orang.
create or replace function public.issue_booking_invoice(p_booking_id uuid)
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
  -- auth.uid() null hanya sah untuk service_role (webhook, halaman pelanggan lewat token).
  if v_uid is null and auth.role() = 'authenticated' then
    raise exception 'booking_not_found' using errcode = 'BK103';
  end if;
  -- Kunci baris booking: penerbit bersamaan untuk booking yang sama antre di sini.
  select id, merchant_id, status, paid_at, paid_on_site_at into v_booking
    from public.bookings
   where id = p_booking_id and (v_uid is null or merchant_id = v_uid)
     for update;
  if not found then
    raise exception 'booking_not_found' using errcode = 'BK103';
  end if;

  select * into v_invoice from public.invoices where booking_id = p_booking_id;
  if found then
    return v_invoice;
  end if;
  if v_booking.status <> 'PAID' and v_booking.paid_at is null and v_booking.paid_on_site_at is null then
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

revoke execute on function public.issue_booking_invoice(uuid) from public, anon;
grant execute on function public.issue_booking_invoice(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
