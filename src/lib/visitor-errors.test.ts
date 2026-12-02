import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { NextResponse } from "next/server";

import errorsId from "../../messages/id/errors.json";
import { customerManageErrorMessage } from "./booking/customer-manage";
import { COURT_API_ERRORS } from "./booking/court-loader";
import { isKnownBookingError, mapPublicBookingError } from "./booking/errors";
import { USERNAME_CHECK_MESSAGES } from "./marketing/username-check";
import { GENERIC_ORDER_ERROR, mapOrderError } from "./orders/errors";
import { chargeFailureMessage } from "./payments/charge-booking";
import { SandboxBlockedError } from "./payments/environment";
import { ChargeRejectedError } from "./payments/errors";
import { localizeResponse, visitorErrorText } from "./visitor-errors";

const API_DIRS = ["bookings", "pesanan", "vouchers", "slots", "meja", "username-check"].map((d) => join("src/app/api", d));

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? routeFiles(path) : name === "route.ts" ? [path] : [];
  });
}

/** Teks galat literal di rute publik: `error: "..."`, `message: "..."`, dan `failed(404, "...")`. */
function routeLiterals(): string[] {
  const found = new Set<string>();
  for (const file of API_DIRS.flatMap(routeFiles)) {
    for (const m of readFileSync(file, "utf8").matchAll(/(?:(?:error|message): *|failed\(\d+, *)"([^"]+)"/g)) {
      if (/[a-z]/.test(m[1])) found.add(m[1]); // kode mesin (BK092, RATE_LIMITED) bukan teks
    }
  }
  return [...found];
}

/** Kode RPC kelola booking oleh pelanggan (customer-manage.ts). */
const CUSTOMER_MANAGE_CODES = ["BK040", "BK041", "BK042", "BK043", "BK044", "BK045", "BK046", "BK003", "23P01", "BK001", "P0006", "BK060", "BK061", "BK072", "BK073"];

/** Semua teks Indonesia yang bisa sampai ke pengunjung lewat /api publik. */
function visitorMessages(): string[] {
  const bookingCodes = Object.keys(errorsId).filter((code) => isKnownBookingError(code));
  const orderCodes = Object.keys(errorsId).concat("55P03").map((code) => mapOrderError(code).message);
  const charge = (error: unknown, method?: "qris" | "card") => chargeFailureMessage(error, method);
  const checkout = (text: string) => text.replace("QRIS ", "online ").replace("kode pembayaran", "halaman pembayaran");
  const chargeTexts = [
    charge(new Error("x")),
    charge(new ChargeRejectedError("MIDTRANS", "x", "x")),
    charge(new SandboxBlockedError()),
    charge(new ChargeRejectedError("MIDTRANS", "x", "x"), "card"),
  ];
  return [
    ...routeLiterals(),
    ...bookingCodes.map((code) => mapPublicBookingError(code).mapped.message),
    mapPublicBookingError("BK053").mapped.message,
    mapPublicBookingError("tidak-dikenal").mapped.message,
    ...orderCodes,
    GENERIC_ORDER_ERROR.message,
    ...[...CUSTOMER_MANAGE_CODES, undefined].map((code) => customerManageErrorMessage(code)),
    ...Object.values(USERNAME_CHECK_MESSAGES),
    ...Object.values(COURT_API_ERRORS).map((e) => e.message),
    "Gagal memproses pembayaran, silakan coba lagi.",
    ...chargeTexts,
    ...chargeTexts.map(checkout),
  ];
}

test("id: teks galat dikembalikan byte-identik", () => {
  for (const text of visitorMessages()) assert.equal(visitorErrorText("id", text), text);
});

test("en: setiap teks galat publik punya terjemahan", () => {
  const untranslated = visitorMessages().filter((text) => visitorErrorText("en", text) === text);
  assert.deepEqual(untranslated, []);
});

test("en: contoh terjemahan dan argumen", () => {
  assert.equal(visitorErrorText("en", "Merchant tidak ditemukan"), "Business not found");
  assert.equal(
    visitorErrorText("en", "Jam tersebut baru saja dipesan orang lain, silakan pilih jadwal lain."),
    "That time was just booked by someone else. Please choose another time.",
  );
  assert.match(visitorErrorText("en", charge2()), /^The business cannot accept Kartu kredit atau debit payments right now/);
  // Teks yang tidak dikenal tidak pernah diubah (tidak ada teks mentah baru yang dibuat).
  assert.equal(visitorErrorText("en", "relation x does not exist"), "relation x does not exist");
});

function charge2() {
  return chargeFailureMessage(new SandboxBlockedError(), "card");
}

test("localizeResponse: id tidak menyentuh respons; en menerjemahkan error/message, kode dan status tetap", async () => {
  const idRes = NextResponse.json({ error: "Pesanan tidak ditemukan", code: "not_found" }, { status: 404 });
  assert.equal(await localizeResponse(idRes, "id"), idRes);

  const textError = await localizeResponse(
    NextResponse.json({ error: "Pesanan tidak ditemukan", code: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } }),
    "en",
  );
  assert.equal(textError.status, 404);
  assert.equal(textError.headers.get("cache-control"), "no-store");
  assert.deepEqual(await textError.json(), { error: "Order not found", code: "not_found" });

  const codeError = await localizeResponse(
    NextResponse.json({ error: "BK091", message: mapOrderError("BK091").message }, { status: 409 }),
    "en",
  );
  assert.equal(codeError.status, 409);
  assert.deepEqual(await codeError.json(), {
    error: "BK091",
    message: "An item has just run out. Reload the menu, then order again.",
  });

  const ok = NextResponse.json({ ok: true, payment: { display: { kind: "qr" } } });
  assert.equal(await localizeResponse(ok, "en"), ok);
  const plain = new NextResponse("teks", { status: 400 });
  assert.equal(await localizeResponse(plain, "en"), plain);
  const broken = new NextResponse("{rusak", { status: 500, headers: { "content-type": "application/json" } });
  assert.equal(await localizeResponse(broken, "en"), broken);
});
