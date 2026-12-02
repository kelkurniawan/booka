import assert from "node:assert/strict";
import { test } from "node:test";

import { detectVisitorLocale, isMerchantPath, landingRedirect, requestVisitorLocale, resolveRequestLocale } from "./detect";

test("requestVisitorLocale (/api): body locale, lalu cookie, negara, Accept-Language, lalu id", () => {
  const req = (headers: Record<string, string> = {}) => new Request("http://localhost/api/x", { headers });
  assert.equal(requestVisitorLocale(req({ cookie: "NEXT_LOCALE=id", "accept-language": "id" }), "en"), "en");
  assert.equal(requestVisitorLocale(req({ cookie: "a=1; NEXT_LOCALE=en; b=2", "accept-language": "id-ID" })), "en");
  assert.equal(requestVisitorLocale(req({ cookie: "NEXT_LOCALE=id", "accept-language": "en-US" })), "id");
  assert.equal(requestVisitorLocale(req({ "accept-language": "en-GB,en;q=0.9" })), "en");
  assert.equal(requestVisitorLocale(req({ "accept-language": "id-ID" })), "id");
  assert.equal(requestVisitorLocale(req()), "id");
  // Negara seperti halaman: di luar Indonesia en walau browser meminta bahasa lain; cookie menang.
  assert.equal(requestVisitorLocale(req({ "x-vercel-ip-country": "DE", "accept-language": "de" })), "en");
  assert.equal(requestVisitorLocale(req({ "x-vercel-ip-country": "ID", "accept-language": "en-US" })), "id");
  assert.equal(requestVisitorLocale(req({ cookie: "NEXT_LOCALE=id", "x-vercel-ip-country": "US" })), "id");
  // Nilai asing (body, cookie, bahasa lain) diabaikan.
  assert.equal(requestVisitorLocale(req({ cookie: "NEXT_LOCALE=zh", "x-vercel-ip-country": "US" }), "fr"), "en");
  assert.equal(requestVisitorLocale(req({ cookie: "NEXT_LOCALE=zh" }), "fr"), "id");
  assert.equal(requestVisitorLocale(req({ cookie: "XNEXT_LOCALE=en" })), "id");
});

test("landingRedirect: hanya / dan /untuk/<slug> untuk pengunjung English, bukan bot atau domain sendiri", () => {
  const us = { country: "US", isCustomDomain: false };
  assert.equal(landingRedirect({ ...us, pathname: "/" }), "/en");
  assert.equal(landingRedirect({ pathname: "/untuk/salon", country: "DE", isCustomDomain: false }), "/en/untuk/salon");
  assert.equal(landingRedirect({ ...us, pathname: "/", cookie: "id" }), null);
  assert.equal(landingRedirect({ pathname: "/", country: "ID", cookie: "en", isCustomDomain: false }), "/en");
  assert.equal(landingRedirect({ pathname: "/", country: "ID", isCustomDomain: false }), null);
  const googlebot = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
  assert.equal(landingRedirect({ ...us, pathname: "/", userAgent: googlebot }), null);
  assert.equal(landingRedirect({ ...us, pathname: "/michael-kurniawan" }), null);
  assert.equal(landingRedirect({ ...us, pathname: "/en" }), null);
  assert.equal(landingRedirect({ ...us, pathname: "/en/untuk/salon" }), null);
  assert.equal(landingRedirect({ ...us, pathname: "/untuk/salon/opengraph-image" }), null);
  assert.equal(landingRedirect({ ...us, pathname: "/masuk" }), null);
  assert.equal(landingRedirect({ ...us, pathname: "/untuk/tidak-ada" }), null);
  assert.equal(landingRedirect({ country: "US", pathname: "/", isCustomDomain: true }), null);
  // Tanpa header negara (lokal): Accept-Language.
  assert.equal(landingRedirect({ pathname: "/", acceptLanguage: "en-US,en;q=0.9", isCustomDomain: false }), "/en");
});

test("cookie NEXT_LOCALE menang atas negara", () => {
  assert.equal(detectVisitorLocale({ cookie: "en", country: "ID" }), "en");
  assert.equal(detectVisitorLocale({ cookie: "id", country: "US" }), "id");
});

test("negara: ID -> id, negara lain -> en", () => {
  assert.equal(detectVisitorLocale({ country: "US" }), "en");
  assert.equal(detectVisitorLocale({ country: "ID" }), "id");
  assert.equal(detectVisitorLocale({ country: "JP", acceptLanguage: "id-ID" }), "en");
});

test("tanpa negara: Accept-Language menurut bobot q, lalu id", () => {
  assert.equal(detectVisitorLocale({ acceptLanguage: "en-US" }), "en");
  assert.equal(detectVisitorLocale({ acceptLanguage: "fr-FR,fr;q=0.9,en;q=0.8" }), "en");
  assert.equal(detectVisitorLocale({ acceptLanguage: "en;q=0.5, id-ID" }), "id");
  // Nama parameter tidak peka huruf besar (RFC 9110).
  assert.equal(detectVisitorLocale({ acceptLanguage: "en;Q=0.1, id;q=0.5" }), "id");
  assert.equal(detectVisitorLocale({ acceptLanguage: "de-DE" }), "id");
  assert.equal(detectVisitorLocale({}), "id");
});

test("perayap dan pratinjau tautan selalu id", () => {
  const googlebot = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
  assert.equal(detectVisitorLocale({ country: "US", userAgent: googlebot }), "id");
  assert.equal(detectVisitorLocale({ country: "US", userAgent: "WhatsApp/2.23.20.0" }), "id");
  assert.equal(detectVisitorLocale({ country: "US", userAgent: "facebookexternalhit/1.1" }), "id");
});

test("cookie bahasa asing diabaikan", () => {
  assert.equal(detectVisitorLocale({ cookie: "fr", country: "ID" }), "id");
  assert.equal(detectVisitorLocale({ cookie: "fr", country: "US" }), "en");
  // zh dan ja hanya untuk dashboard, bukan halaman pengunjung.
  assert.equal(detectVisitorLocale({ cookie: "zh", country: "ID" }), "id");
});

test("wilayah merchant hanya /dashboard dan /onboarding beserta turunannya", () => {
  assert.equal(isMerchantPath("/dashboard"), true);
  assert.equal(isMerchantPath("/dashboard/bookings"), true);
  assert.equal(isMerchantPath("/onboarding"), true);
  assert.equal(isMerchantPath("/dashboard-lama"), false);
  assert.equal(isMerchantPath("/pesanan/x"), false);
});

test("resolveRequestLocale: merchant memakai bahasa akun, pengunjung memakai bahasa pengunjung", () => {
  assert.equal(resolveRequestLocale({ pathname: "/dashboard/bookings", visitorLocale: "id", merchantLocale: "zh" }), "zh");
  assert.equal(resolveRequestLocale({ pathname: "/dashboard", visitorLocale: "en", merchantLocale: "zh" }), "zh");
  assert.equal(resolveRequestLocale({ pathname: "/dashboard", visitorLocale: "en", merchantLocale: null }), "en");
  assert.equal(resolveRequestLocale({ pathname: "/onboarding", visitorLocale: "en", merchantLocale: null }), "en");
  assert.equal(resolveRequestLocale({ pathname: "/onboarding", visitorLocale: "en", merchantLocale: "ja" }), "ja");
  assert.equal(resolveRequestLocale({ pathname: "/pesanan/x", visitorLocale: "en", merchantLocale: "zh" }), "en");
  assert.equal(resolveRequestLocale({ pathname: "/michael-kurniawan", visitorLocale: "id", merchantLocale: null }), "id");
  assert.equal(resolveRequestLocale({ pathname: "/", visitorLocale: "en", merchantLocale: null }), "en");
});

test("resolveRequestLocale: awalan /en menang atas bahasa pengunjung", () => {
  assert.equal(resolveRequestLocale({ pathname: "/en", visitorLocale: "id", merchantLocale: null }), "en");
  assert.equal(resolveRequestLocale({ pathname: "/en/untuk/salon", visitorLocale: "id", merchantLocale: null }), "en");
  // Hanya segmen utuh: username berawalan "en" tetap mengikuti pengunjung.
  assert.equal(resolveRequestLocale({ pathname: "/enak-salon", visitorLocale: "id", merchantLocale: null }), "id");
});
