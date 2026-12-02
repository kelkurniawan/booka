import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findBusinessType } from "@/lib/business/catalog";
import { PROVIDER_METHODS } from "@/lib/payments/methods";
import { availabilitySchema } from "@/lib/validations/availability";
import { bannerFormSchema } from "@/lib/validations/banner";
import { courtProfileSchema } from "@/lib/validations/court";
import { diningLayoutSchema } from "@/lib/validations/dining";
import { serviceSchema, courtServiceSchema } from "@/lib/validations/service";
import { staffProfileSchema } from "@/lib/validations/staff";
import { menuCategorySchema, menuItemSchema, orderingSettingsSchema } from "@/lib/validations/table-order";
import { voucherFormSchema } from "@/lib/validations/voucher";

import { demoPreset, type DemoPreset } from "./presets";
import { DEMO_SECTORS, DEMO_SECTOR_INFO } from "./sectors";

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("sektor demo", () => {
  it("tujuh sektor, urutan dan username persis", () => {
    assert.deepEqual([...DEMO_SECTORS], ["salon", "barbershop", "restoran", "lapangan", "klinik", "fotografer", "kelas"]);
    for (const s of DEMO_SECTORS) assert.equal(DEMO_SECTOR_INFO[s].username, `demo-${s}`);
  });

  it("slug katalog ada di katalog (kecuali restoran, tanpa jenis usaha)", () => {
    for (const s of DEMO_SECTORS) {
      const slug = DEMO_SECTOR_INFO[s].catalogTypeSlug;
      if (s === "restoran") assert.equal(slug, null);
      else assert.ok(findBusinessType(slug!), s);
    }
  });
});

for (const sector of DEMO_SECTORS) {
  describe(`preset ${sector}`, () => {
    const p: DemoPreset = demoPreset(sector);

    it("layanan lolos skema editor dan berangkat dari template katalog", () => {
      assert.ok(p.services.length >= 1);
      const slug = DEMO_SECTOR_INFO[sector].catalogTypeSlug;
      const names = slug ? findBusinessType(slug)!.templates.map((t) => t.name) : null;
      for (const s of p.services) {
        const r = serviceSchema.safeParse({
          name: s.name, description: s.description, price: s.price, duration_minutes: s.duration_minutes,
          payment_mode: s.payment_mode, deposit_type: s.deposit_type, deposit_value: s.deposit_value,
          partyMin: s.party_min, partyMax: s.party_max, seatDurationMinutes: s.seat_duration_minutes,
        });
        assert.ok(r.success, `${s.name}: ${JSON.stringify(r.error?.issues)}`);
        assert.ok(s.duration_minutes >= 5 && s.duration_minutes <= 480);
        if (names) assert.ok(names.includes(s.name), `${s.name} bukan template`);
      }
    });

    it("jam buka lolos skema, satu rentang per hari", () => {
      assert.ok(p.hours.length > 0);
      for (const h of p.hours) assert.ok(availabilitySchema.safeParse(h).success);
      assert.equal(new Set(p.hours.map((h) => h.day_of_week)).size, p.hours.length);
    });

    it("staf, voucher, banner lolos skema", () => {
      for (const st of p.staff ?? []) {
        assert.ok(staffProfileSchema.safeParse({ role: st.role, bio: st.bio, tags: st.tags, photo_path: null, show_motion: false }).success, st.name);
      }
      assert.ok(p.vouchers.length >= 1);
      for (const v of p.vouchers) {
        const r = voucherFormSchema.safeParse({ ...v, scope: "all", service_ids: [] });
        assert.ok(r.success, JSON.stringify(r.error?.issues));
        assert.equal(v.is_public, true);
      }
      assert.ok(p.banners.length >= 1);
      for (const b of p.banners) {
        const r = bannerFormSchema.safeParse({
          source: "TEMPLATE", tag_text: b.tag_text, title: b.title, body: b.body, color: b.color,
          cta_text: b.cta_text, target_kind: b.link_voucher ? "VOUCHER" : null,
          target_voucher_id: b.link_voucher ? UUID(9) : null, published: true,
        });
        assert.ok(r.success, JSON.stringify(r.error?.issues));
      }
    });

    it("metode bayar: subset Midtrans dan Xendit, lengkap per grup", () => {
      const pm = p.paymentMethods;
      for (const m of pm) {
        assert.ok(PROVIDER_METHODS.MIDTRANS.includes(m) && PROVIDER_METHODS.XENDIT.includes(m), m);
      }
      assert.ok(pm.includes("qris") && pm.includes("shopeepay") && pm.includes("card"));
      assert.ok(pm.some((m) => m.startsWith("va_")));
      assert.ok(p.defaultPaymentMethod === null || pm.includes(p.defaultPaymentMethod));
    });

    it("booking contoh: rentang, status campuran, mode sesuai layanan, tanpa tumpang tindih", () => {
      const bs = p.sampleBookings;
      assert.ok(bs.length >= 8);
      assert.ok(bs.some((b) => b.daysAgo > 0) && bs.some((b) => b.daysAgo < 0));
      assert.ok(bs.every((b) => b.daysAgo <= 30 && b.daysAgo >= -7));
      assert.ok(new Set(bs.map((b) => b.status)).size >= 2);
      const spans = new Map<string, [number, number][]>();
      for (const b of bs) {
        const svc = p.services[b.serviceIndex];
        assert.ok(svc, "serviceIndex");
        assert.equal(b.paymentMode, svc.payment_mode);
        if (b.paymentMode === "ON_SITE") assert.ok(["CONFIRMED", "CANCELLED"].includes(b.status));
        if (b.paymentMode === "REQUEST") assert.ok(["REQUESTED", "PAID", "CANCELLED"].includes(b.status));
        if (b.status === "PENDING") assert.ok(b.daysAgo < 0, "PENDING hanya masa depan");
        if (b.staffIndex !== undefined) assert.ok(p.staff?.[b.staffIndex]);
        if (b.courtIndex !== undefined) assert.ok(p.courts?.courts[b.courtIndex]);
        if (b.tableKey !== undefined) assert.ok(p.dining?.tables.some((t) => t.key === b.tableKey));
        const dur = b.durationMinutes ?? svc.seat_duration_minutes ?? svc.duration_minutes;
        const start = -b.daysAgo * 1440 + b.hour * 60 + (b.minute ?? 0);
        const key = `${b.staffIndex ?? ""}|${b.courtIndex ?? ""}|${b.tableKey ?? ""}`;
        const list = spans.get(key) ?? [];
        for (const [s, e] of list) assert.ok(start >= e || start + dur <= s, `tumpang tindih ${key} hari ${b.daysAgo} jam ${b.hour}`);
        list.push([start, start + dur]);
        spans.set(key, list);
      }
    });
  });
}

describe("fitur per sektor", () => {
  it("salon dan barbershop: staf berprofil, DEPOSIT dan FULL", () => {
    for (const s of ["salon", "barbershop"] as const) {
      const p = demoPreset(s);
      assert.ok((p.staff?.length ?? 0) >= 2);
      const modes = new Set(p.services.map((x) => x.payment_mode));
      assert.ok(modes.has("DEPOSIT") && modes.has("FULL"));
      assert.ok(p.staff!.every((x) => x.role && x.bio && x.tags.length > 0));
    }
  });

  it("klinik: REQUEST dan ON_SITE", () => {
    const modes = new Set(demoPreset("klinik").services.map((x) => x.payment_mode));
    assert.ok(modes.has("REQUEST") && modes.has("ON_SITE"));
  });

  it("fotografer: DEPOSIT harga tinggi", () => {
    const p = demoPreset("fotografer");
    assert.ok(p.services.some((x) => x.payment_mode === "DEPOSIT" && x.price >= 500_000));
  });

  it("default metode: sebagian sektor null, sebagian terisi", () => {
    const d = DEMO_SECTORS.map((s) => demoPreset(s).defaultPaymentMethod);
    assert.ok(d.includes(null) && d.some((x) => x !== null));
  });

  it("lapangan: dua lapangan, harga jam ramai lolos skema", () => {
    const p = demoPreset("lapangan");
    const c = p.courts!;
    assert.equal(c.courts.length, 2);
    for (const court of c.courts) assert.ok(courtProfileSchema.safeParse(court).success, court.name);
    const r = courtServiceSchema.safeParse({
      unit: c.unit_minutes, minMinutes: c.min_minutes, maxMinutes: c.max_minutes,
      courtIds: [UUID(1), UUID(2)],
      rules: c.rules.map((x) => ({ days: x.days, start: x.start, end: x.end, pricePerHour: x.price_per_hour })),
    });
    assert.ok(r.success, JSON.stringify(r.error?.issues));
    assert.ok(c.rules.length >= 1);
    for (const b of p.sampleBookings) {
      const d = b.durationMinutes ?? 60;
      assert.ok(d % c.unit_minutes === 0 && d >= c.min_minutes && d <= c.max_minutes);
    }
  });

  it("restoran: TABLE, denah, menu, pesan dari meja, pajak", () => {
    const p = demoPreset("restoran");
    const d = p.dining!;
    assert.equal(d.tableMode, "TABLE");
    const aid = new Map(d.areas.map((a, i) => [a.key, UUID(100 + i)]));
    const tid = new Map(d.tables.map((t, i) => [t.key, UUID(200 + i)]));
    const r = diningLayoutSchema.safeParse({
      areas: d.areas.map((a, i) => ({ id: aid.get(a.key), name: a.name, sort_order: i })),
      tables: d.tables.map((t, i) => ({
        id: tid.get(t.key), area_id: aid.get(t.area), name: t.name, min_seats: t.min_seats, max_seats: t.max_seats,
        shape: t.shape, grid_x: t.grid_x, grid_y: t.grid_y, grid_w: t.grid_w, grid_h: t.grid_h, note: t.note,
        bookable_online: true, joinable_with: (t.joinable_with ?? []).map((k) => tid.get(k)), sort_order: i,
      })),
    });
    assert.ok(r.success, JSON.stringify(r.error?.issues));
    assert.ok(d.menu.length >= 2);
    for (const c of d.menu) {
      assert.ok(menuCategorySchema.safeParse({ name: c.name }).success);
      assert.ok(c.items.length >= 2);
      for (const it of c.items) {
        assert.ok(menuItemSchema.safeParse({ categoryId: UUID(1), name: it.name, description: it.description, price: it.price, isAvailable: true }).success, it.name);
      }
    }
    assert.ok(orderingSettingsSchema.safeParse(d.orderingSettings).success);
    assert.equal(d.orderingSettings.enabled, true);
    assert.equal(d.orderingSettings.taxEnabled, true);
    assert.ok(p.services.some((s) => s.seat_duration_minutes !== null && s.party_max !== null));
  });
});
