import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseAnalyticsParams } from "@/lib/analytics/params";

import { controlLinks, owedLink, rangeText } from "./links";

const NOW = new Date("2026-11-30T05:00:00Z"); // 30 Nov 2026 siang WIB
const SVC = "11111111-2222-3333-4444-555555555555";
const p = (sp: Record<string, string>) => parseAnalyticsParams(sp, NOW);

describe("controlLinks", () => {
  it("periode mempertahankan banding dan layanan", () => {
    const l = controlLinks(p({ periode: "90", banding: "0", layanan: SVC }));
    assert.deepEqual(
      l.periods.map((x) => [x.label, x.on, x.href]),
      [
        ["7 hari", false, `/dashboard/analitik?periode=7&banding=0&layanan=${SVC}`],
        ["30 hari", false, `/dashboard/analitik?periode=30&banding=0&layanan=${SVC}`],
        ["90 hari", true, `/dashboard/analitik?periode=90&banding=0&layanan=${SVC}`],
        ["1 tahun", false, `/dashboard/analitik?periode=365&banding=0&layanan=${SVC}`],
      ],
    );
  });
  it("banding membalik nilai sekarang", () => {
    assert.equal(controlLinks(p({})).compare, "/dashboard/analitik?periode=30&banding=0");
    assert.equal(controlLinks(p({ banding: "0" })).compare, "/dashboard/analitik?periode=30");
  });
  it("hapus saringan hanya membuang layanan", () => {
    assert.equal(controlLinks(p({ periode: "7", layanan: SVC })).clearService, "/dashboard/analitik?periode=7");
  });
  it("CSV memakai param yang sama", () => {
    assert.equal(
      controlLinks(p({ periode: "365", banding: "0", layanan: SVC })).csv,
      `/dashboard/analitik/csv?periode=365&banding=0&layanan=${SVC}`,
    );
  });
});

describe("rangeText", () => {
  it("mengikuti papan per periode", () => {
    assert.equal(rangeText(p({ periode: "7" })), "24 sampai 30 Nov 2026");
    assert.equal(rangeText(p({ periode: "30" })), "1 sampai 30 Nov 2026");
    assert.equal(rangeText(p({ periode: "90" })), "2 Sep sampai 30 Nov 2026");
    assert.equal(rangeText(p({ periode: "365" })), "1 Des 2025 sampai 30 Nov 2026");
  });
});

describe("owedLink", () => {
  it("membuka filter Sisa belum ditagih di Booking, lintas tab", () => {
    assert.equal(owedLink(p({}), 3).href, "/dashboard/bookings?bayar=SISA");
  });
  it("menyebut jumlah booking bila tanpa saringan layanan", () => {
    assert.equal(owedLink(p({}), 1200).label, "Lihat 1.200 booking sisa belum ditagih");
  });
  it("tanpa angka saat saringan layanan aktif, karena Booking tidak menyaring per layanan", () => {
    assert.equal(owedLink(p({ layanan: SVC }), 3).label, "Lihat semua sisa belum ditagih");
  });
});
