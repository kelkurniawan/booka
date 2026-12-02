import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { courtPrice } from "@/lib/booking/court";
import { computeAmounts } from "@/lib/booking/payment-mode";
import { isoDayOfWeek, jakartaDateISO, jakartaWallClockToUtc } from "@/lib/booking/slots";
import { loadMerchantCredential, storeMerchantCredential } from "@/lib/payments/credentials";
import { bannerFormSchema, bannerFormToRow } from "@/lib/validations/banner";
import { normalizeWhatsapp } from "@/lib/validations/merchant";
import { voucherFormSchema, voucherFormToRow } from "@/lib/validations/voucher";
import type { Booking, Database, DayOfWeek, PaymentProvider } from "@/types/database";

import { demoPreset, type DemoPreset } from "./presets";
import type { DemoSector } from "./sectors";

export type SeedDeps = {
  now?: Date;
  loadCredential?: typeof loadMerchantCredential;
  storeCredential?: typeof storeMerchantCredential;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ACTIVE_STATUSES = new Set(["PENDING", "PAID", "CONFIRMED", "REQUESTED"]);

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const pad = (n: number) => String(n).padStart(2, "0");

function addDays(dateISO: string, days: number): string {
  const [y, m, d] = dateISO.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Galat tulis dilempar; pemanggil memetakannya ke BK117. Teks Postgres tidak pernah sampai ke klien. */
function must<T extends { error: { message?: string } | null }>(label: string, res: T): T {
  if (res.error) throw new Error(`Penyemai demo gagal di ${label}: ${res.error.message ?? "galat"}`);
  return res;
}

/**
 * Siapkan ulang akun demo: hapus lewat `reset_demo_merchant`, lalu tulis preset
 * sektornya dengan admin client. Setiap tulis memakai id akun demo; id pemilik
 * hanya dipakai untuk membaca koneksi dan kredensial sandbox-nya.
 * Tidak transaksional: bila gagal di tengah, "Siapkan ulang" menghapus sisa lalu menyemai lagi.
 */
export async function seedDemoMerchant(
  admin: SupabaseClient<Database>,
  input: { merchantId: string; ownerId: string; sector: DemoSector },
  deps: SeedDeps = {},
): Promise<{ sandboxCopied: boolean }> {
  const { merchantId, ownerId } = input;
  const now = deps.now ?? new Date();
  const p = demoPreset(input.sector);
  // Denah meja dan aturan harga lapangan hanya ditulis RPC ber-auth.uid() (tipe Insert kosong),
  // voucher dan kategori menu tidak menerima id di tipe Insert; ditulis langsung dengan bentuk yang sama.
  const raw = admin as unknown as SupabaseClient;
  const id = () => crypto.randomUUID();

  must("reset", await admin.rpc("reset_demo_merchant", { p_merchant_id: merchantId }));

  // Koneksi dulu: merchant_settings.order_pay_online butuh koneksi ACTIVE (BK101).
  const copied = await copySandboxConnections(admin, merchantId, ownerId, deps);
  let activeProvider: PaymentProvider | null = null;
  if (copied.length > 0) {
    const { data: owner } = must(
      "baca pemilik",
      await admin.from("merchants").select("active_payment_provider").eq("id", ownerId).maybeSingle(),
    );
    const ownerActive = owner?.active_payment_provider ?? null;
    activeProvider = ownerActive && copied.includes(ownerActive) ? ownerActive : copied[0];
  }

  must(
    "merchants",
    await admin
      .from("merchants")
      .update({
        full_name: p.businessName,
        bio: p.bio,
        subscription_tier: "STUDIO",
        ...(activeProvider ? { active_payment_provider: activeProvider } : {}),
      })
      .eq("id", merchantId),
  );
  must(
    "onboarded_at",
    await admin.from("merchants").update({ onboarded_at: now.toISOString() }).eq("id", merchantId).is("onboarded_at", null),
  );

  const dining = p.dining;
  const ordering = dining?.orderingSettings;
  must(
    "merchant_settings",
    await admin
      .from("merchant_settings")
      .update({
        payment_methods: p.paymentMethods,
        default_payment_method: p.defaultPaymentMethod,
        unavailable_methods: [],
        table_mode: dining?.tableMode ?? "NONE",
        seats_per_slot: dining?.tableMode === "AREA" ? dining.capacity.seatsPerSlot : null,
        table_hold_minutes: dining?.capacity.tableHoldMinutes ?? 15,
        auto_join_tables: dining?.tableMode === "TABLE" ? dining.capacity.autoJoinTables : false,
        ordering_enabled: ordering?.enabled ?? false,
        order_pay_cashier: ordering?.payCashier ?? true,
        order_pay_online: (ordering?.payOnline ?? false) && copied.length > 0,
        order_tax_enabled: ordering?.taxEnabled ?? false,
        order_tax_name: ordering?.taxName ?? "PB1",
        order_tax_rate: ordering?.taxRate ?? null,
        order_tax_inclusive: ordering?.taxInclusive ?? false,
      })
      .eq("merchant_id", merchantId),
  );

  // Tema ditulis ulang utuh: penyetelan tema sisa demo sebelumnya ikut hilang.
  must("hapus tema", await admin.from("merchant_themes").delete().eq("merchant_id", merchantId));
  must("tema", await admin.from("merchant_themes").insert({ merchant_id: merchantId, preset: p.themePresetId }));

  must(
    "availability",
    await admin
      .from("availability")
      .insert(p.hours.map((h) => ({ merchant_id: merchantId, ...h, day_of_week: h.day_of_week as DayOfWeek }))),
  );

  const serviceIds = p.services.map(id);
  must(
    "services",
    await admin.from("services").insert(
      p.services.map((s, i) => ({
        id: serviceIds[i],
        merchant_id: merchantId,
        ...s,
        is_active: true,
        sort_order: i,
        // Preset lapangan: semua layanannya sewa; lama main minimum jadi duration_minutes.
        ...(p.courts
          ? { duration_minutes: p.courts.min_minutes, court_unit_minutes: p.courts.unit_minutes, court_max_minutes: p.courts.max_minutes }
          : {}),
      })),
    ),
  );

  const staffIds = (p.staff ?? []).map(id);
  if (p.staff?.length) {
    must(
      "staff",
      await admin.from("staff").insert(p.staff.map((s, i) => ({ id: staffIds[i], merchant_id: merchantId, ...s, sort_order: i }))),
    );
  }

  const courtIds = (p.courts?.courts ?? []).map(id);
  if (p.courts) {
    const { courts, rules } = p.courts;
    must(
      "courts",
      await admin.from("courts").insert(courts.map((c, i) => ({ id: courtIds[i], merchant_id: merchantId, ...c, sort_order: i }))),
    );
    must(
      "service_courts",
      await admin
        .from("service_courts")
        .insert(serviceIds.flatMap((service_id) => courtIds.map((court_id) => ({ service_id, court_id, merchant_id: merchantId })))),
    );
    must(
      "court_price_rules",
      await raw.from("court_price_rules").insert(
        serviceIds.flatMap((service_id) =>
          rules.flatMap((r) =>
            r.days.map((day_of_week) => ({
              merchant_id: merchantId,
              service_id,
              day_of_week,
              start_time: r.start,
              end_time: r.end,
              price_per_hour: r.price_per_hour,
            })),
          ),
        ),
      ),
    );
  }

  const areaIds = new Map((dining?.areas ?? []).map((a) => [a.key, id()]));
  const tableIds = new Map((dining?.tables ?? []).map((t) => [t.key, id()]));
  if (dining) {
    must(
      "dining_areas",
      await raw
        .from("dining_areas")
        .insert(dining.areas.map((a, i) => ({ id: areaIds.get(a.key), merchant_id: merchantId, name: a.name, sort_order: i }))),
    );
    must(
      "dining_tables",
      await raw.from("dining_tables").insert(
        dining.tables.map(({ key, area, joinable_with, ...t }, i) => ({
          id: tableIds.get(key),
          merchant_id: merchantId,
          area_id: areaIds.get(area),
          ...t,
          bookable_online: true,
          joinable_with: (joinable_with ?? []).map((k) => tableIds.get(k)),
          sort_order: i,
        })),
      ),
    );
    const categoryIds = dining.menu.map(id);
    must(
      "menu_categories",
      await raw
        .from("menu_categories")
        .insert(dining.menu.map((c, i) => ({ id: categoryIds[i], merchant_id: merchantId, name: c.name, sort_order: i }))),
    );
    must(
      "menu_items",
      await admin.from("menu_items").insert(
        dining.menu.flatMap((c, ci) =>
          c.items.map((item, i) => ({ merchant_id: merchantId, category_id: categoryIds[ci], ...item, sort_order: i })),
        ),
      ),
    );
  }

  // Voucher dan banner lewat skema editor yang sama, jadi bentuk barisnya identik.
  const voucherIds = p.vouchers.map(id);
  if (p.vouchers.length > 0) {
    must(
      "vouchers",
      await raw.from("vouchers").insert(
        p.vouchers.map((v, i) => ({
          id: voucherIds[i],
          merchant_id: merchantId,
          ...voucherFormToRow(voucherFormSchema.parse({ ...v, service_ids: [] })),
        })),
      ),
    );
  }
  if (p.banners.length > 0) {
    must(
      "merchant_banners",
      await admin.from("merchant_banners").insert(
        p.banners.map((b, i) => ({
          merchant_id: merchantId,
          sort_order: i,
          ...bannerFormToRow(
            bannerFormSchema.parse({
              source: "TEMPLATE",
              tag_text: b.tag_text,
              title: b.title,
              body: b.body,
              color: b.color,
              cta_text: b.cta_text,
              target_kind: b.link_voucher ? "VOUCHER" : null,
              target_voucher_id: b.link_voucher ? voucherIds[0] : null,
              published: true,
            }),
          ),
        })),
      ),
    );
  }

  const bookings = sampleBookings(p, { merchantId, now, serviceIds, staffIds, courtIds, areaIds, tableIds });
  // created_at tidak ada di tipe Insert; ditulis supaya analitik (lead time, pelanggan baru) masuk akal.
  must("bookings", await raw.from("bookings").insert(bookings));

  // Pelanggan contoh bukan orang sungguhan: semua kanal pengingat dimatikan per booking
  // (lapis kedua: dispatch melewati nomor DEMO_CUSTOMER_PHONE_PREFIX, lihat placeholder.ts).
  must(
    "booking_reminder_prefs",
    await admin.from("booking_reminder_prefs").insert(
      bookings.map((b) => ({ booking_id: b.id, merchant_id: merchantId, whatsapp: false, email: null, day_before: false, same_day: false })),
    ),
  );

  // Funnel seperti create_booking (BOOKED) dan record_paid_event (PAID), plus satu kunjungan
  // per sesi supaya Booking dibuat tidak melebihi Kunjungan.
  must(
    "funnel_events",
    await raw.from("funnel_events").insert(
      bookings.flatMap((b) => {
        const event = (kind: string, at: string) => ({
          merchant_id: merchantId,
          session_id: b.session_id,
          kind,
          service_id: b.service_id,
          booking_id: kind === "VIEW" ? null : b.id,
          created_at: at,
        });
        const viewedAt = new Date(new Date(b.created_at).getTime() - 10 * MINUTE).toISOString();
        return [
          event("VIEW", viewedAt),
          event("BOOKED", b.created_at),
          ...(b.status === "PAID" && b.paid_at ? [event("PAID", b.paid_at)] : []),
        ];
      }),
    ),
  );

  // Trigger invoice hanya berjalan saat UPDATE status; booking yang disisipkan lunas
  // diterbitkan di sini, urut jadwal, supaya nomor invoice mengikuti tanggal.
  const billable = bookings
    .filter((b) => b.status === "PAID" || b.paid_on_site_at)
    .sort((a, b) => a.start_datetime.localeCompare(b.start_datetime));
  for (const b of billable) {
    must("invoice", await admin.rpc("issue_booking_invoice", { p_booking_id: b.id }));
    // Tanggal invoice = saat dibayar, bukan saat penyemaian.
    must(
      "tanggal invoice",
      await raw
        .from("invoices")
        .update({ issued_at: b.paid_at ?? b.paid_on_site_at })
        .eq("merchant_id", merchantId)
        .eq("booking_id", b.id),
    );
  }

  return { sandboxCopied: copied.length > 0 };
}

/** Salin setiap koneksi SANDBOX ACTIVE pemilik ke akun demo (dekripsi lalu enkripsi ulang). */
async function copySandboxConnections(
  admin: SupabaseClient<Database>,
  merchantId: string,
  ownerId: string,
  deps: SeedDeps,
): Promise<PaymentProvider[]> {
  const load = deps.loadCredential ?? loadMerchantCredential;
  const store = deps.storeCredential ?? storeMerchantCredential;
  const { data } = must(
    "baca koneksi pemilik",
    await admin
      .from("payment_connections")
      .select("provider, connection_mode, provider_account_id, scope")
      .eq("merchant_id", ownerId)
      .eq("status", "ACTIVE")
      .eq("environment", "SANDBOX"),
  );

  const copied: PaymentProvider[] = [];
  for (const conn of data ?? []) {
    const cred = await load(ownerId, conn.provider);
    if (!cred || cred.environment !== "SANDBOX") continue;
    must(
      "koneksi demo",
      await admin.from("payment_connections").upsert(
        {
          merchant_id: merchantId,
          provider: conn.provider,
          provider_account_id: conn.provider_account_id,
          status: "ACTIVE",
          connection_mode: conn.connection_mode,
          environment: "SANDBOX",
          scope: conn.scope,
          token_expires_at: null,
        },
        { onConflict: "merchant_id,provider" },
      ),
    );
    // Kredensial terikat ke merchant (secret-box), jadi wajib dienkripsi ulang untuk akun demo.
    await store({ merchantId, provider: conn.provider, accessToken: cred.credential, webhookToken: cred.webhookToken });
    copied.push(conn.provider);
  }

  // Koneksi sandbox demo yang tidak disalin kali ini (pemilik sudah melepasnya) ikut dihapus,
  // supaya peringatan "kunci sandbox" di panel sesuai kenyataan. Kredensial ikut cascade.
  let stale = admin
    .from("payment_connections")
    .delete()
    .eq("merchant_id", merchantId)
    .eq("environment", "SANDBOX");
  if (copied.length > 0) stale = stale.not("provider", "in", `(${copied.join(",")})`);
  must("hapus koneksi demo lama", await stale);
  return copied;
}

type SeedBooking = Database["public"]["Tables"]["bookings"]["Insert"] &
  Pick<Booking, "id" | "status" | "start_datetime" | "paid_at" | "paid_on_site_at" | "service_id" | "created_at"> & {
    session_id: string;
  };

/** Pelanggan booking ke-i memakai pelanggan booking ke-(i mod 8): empat booking terakhir pelanggan kembali. */
const REPEAT_AFTER = 8;

/**
 * Booking contoh relatif terhadap hari ini (WIB). Tanggal yang jatuh di hari tutup
 * digeser ke hari buka terdekat menjauhi hari ini (lampau makin lampau, mendatang
 * makin mendatang), jam tetap. Melempar bila hasilnya di luar jam buka atau
 * bentrok, karena constraint DB akan menolaknya juga.
 */
function sampleBookings(
  p: DemoPreset,
  ids: {
    merchantId: string;
    now: Date;
    serviceIds: string[];
    staffIds: string[];
    courtIds: string[];
    areaIds: Map<string, string>;
    tableIds: Map<string, string>;
  },
): SeedBooking[] {
  const { now } = ids;
  const today = jakartaDateISO(now);
  const hoursByDay = new Map(p.hours.map((h) => [h.day_of_week, h]));
  const courtRules = (p.courts?.rules ?? []).flatMap((r) =>
    r.days.map((d) => ({ dayOfWeek: d as DayOfWeek, start: r.start, end: r.end, pricePerHour: r.price_per_hour })),
  );
  const held: { key: string; start: number; end: number }[] = [];

  return p.sampleBookings.map((b, i) => {
    const customer = p.sampleBookings[i % REPEAT_AFTER];
    const s = p.services[b.serviceIndex];
    const duration = b.durationMinutes ?? s.seat_duration_minutes ?? s.duration_minutes;
    const step = b.daysAgo > 0 ? -1 : 1;
    let date = addDays(today, -b.daysAgo);
    for (let i = 0; i < 7 && !hoursByDay.has(isoDayOfWeek(date)); i++) date = addDays(date, step);
    const open = hoursByDay.get(isoDayOfWeek(date));
    const from = b.hour * 60 + (b.minute ?? 0);
    if (!open || from < toMin(open.start_time) || from + duration > toMin(open.end_time)) {
      throw new Error(`Booking contoh ${s.name} ${date} ${b.hour}:${b.minute ?? 0} di luar jam buka`);
    }

    const hhmm = `${pad(b.hour)}:${pad(b.minute ?? 0)}`;
    const start = jakartaWallClockToUtc(date, hhmm);
    const end = new Date(start.getTime() + duration * MINUTE);
    const table = b.tableKey ? p.dining?.tables.find((t) => t.key === b.tableKey) : undefined;

    if (ACTIVE_STATUSES.has(b.status)) {
      const key = b.courtIndex !== undefined ? `c${b.courtIndex}` : table ? `t${table.key}` : `s${b.staffIndex ?? "-"}`;
      if (held.some((h) => h.key === key && h.start < end.getTime() && start.getTime() < h.end)) {
        throw new Error(`Booking contoh ${s.name} ${date} ${hhmm} bentrok`);
      }
      held.push({ key, start: start.getTime(), end: end.getTime() });
    }

    const price = p.courts
      ? courtPrice({ basePerHour: s.price, rules: courtRules, dateISO: date, startHHMM: hhmm, durationMinutes: duration, unitMinutes: p.courts.unit_minutes }).total
      : s.price;
    const { dueNow, dueOnSite } = computeAmounts({ ...s, price }, b.paymentMode);
    // Dipesan 1 sampai 5 hari sebelumnya (deterministik), dibayar atau dibatalkan 30 menit
    // kemudian: created_at <= paid_at <= now dan paid_at <= start.
    const createdAt = new Date(Math.min(start.getTime(), now.getTime()) - (1 + (i % 5)) * 24 * HOUR);
    const created = createdAt.toISOString();
    const before = new Date(createdAt.getTime() + 30 * MINUTE).toISOString();
    // Booking yang sudah lewat dianggap datang dan sisa tagihannya lunas di tempat.
    const done = end <= now && (b.status === "PAID" || b.status === "CONFIRMED");
    const settledOnSite = done && dueOnSite > 0 ? end.toISOString() : null;
    const expiresIn24h = new Date(now.getTime() + 24 * HOUR);

    return {
      id: crypto.randomUUID(),
      merchant_id: ids.merchantId,
      service_id: ids.serviceIds[b.serviceIndex],
      service_name: s.name,
      service_price: price,
      duration_minutes: duration,
      start_datetime: start.toISOString(),
      end_datetime: end.toISOString(),
      customer_name: customer.customerName,
      customer_whatsapp: normalizeWhatsapp(customer.customerPhone),
      status: b.status,
      payment_mode: b.paymentMode,
      amount_due_now: dueNow,
      amount_due_on_site: dueOnSite,
      payment_provider: null,
      payment_url: null,
      payment_reference: null,
      payment_method: null,
      late_paid_at: null,
      paid_at: b.status === "PAID" ? before : null,
      cancelled_at: b.status === "CANCELLED" ? before : null,
      cancel_reason: b.status === "CANCELLED" ? "Dibatalkan pelanggan" : null,
      attended_at: done ? end.toISOString() : null,
      paid_on_site_at: settledOnSite,
      paid_on_site_method: settledOnSite ? "CASH" : null,
      // PENDING mendatang ditahan 24 jam supaya reaper tidak membatalkannya selama demo;
      // REQUESTED mengikuti create_booking (24 jam, paling lambat jam mulai). Kolom selalu
      // diisi: insert banyak baris supabase-js mengisi kunci yang hilang dengan NULL.
      expires_at:
        b.status === "PENDING"
          ? expiresIn24h.toISOString()
          : b.status === "REQUESTED"
            ? new Date(Math.min(expiresIn24h.getTime(), start.getTime())).toISOString()
            : created,
      created_at: created,
      session_id: crypto.randomUUID(),
      staff_id: b.staffIndex !== undefined ? ids.staffIds[b.staffIndex] : null,
      staff_name: b.staffIndex !== undefined ? p.staff![b.staffIndex].name : null,
      court_id: b.courtIndex !== undefined ? ids.courtIds[b.courtIndex] : null,
      court_name: b.courtIndex !== undefined ? p.courts!.courts[b.courtIndex].name : null,
      capacity_mode: table ? "TABLE" : "NONE",
      table_id: table ? ids.tableIds.get(table.key)! : null,
      area_id: table ? ids.areaIds.get(table.area)! : null,
      table_label: table?.name ?? null,
      party_size: b.partySize ?? null,
      reschedule_count: 0,
    };
  });
}
