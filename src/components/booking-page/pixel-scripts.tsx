"use client";

/**
 * PERINGATAN KEAMANAN: komponen ini TIDAK BOLEH diimpor dari src/app/pesanan
 * maupun src/app/dashboard. Skrip pixel mengirim URL halaman ke Meta, TikTok
 * dan Google, dan URL /pesanan/[token] memuat token akses booking. Dijaga
 * oleh pixel-no-leak.test.ts. Hanya /[username] dan /[username]/terima-kasih.
 * Tanpa advanced matching: tidak ada nama, nomor WA, atau email yang dikirim.
 */
import Script from "next/script";
import { useSyncExternalStore } from "react";

import { PIXEL_EVENTS, type FunnelStep } from "@/lib/funnel/events";

import { pixelSnippets, type PixelIds } from "./pixel-snippets";

const noSubscribe = () => () => {};

/**
 * Nonce CSP dokumen yang sedang tampil, dibaca dari skrip Next yang sudah ada.
 * Bukan dari props server: setelah navigasi sisi klien CSP yang berlaku tetap
 * milik dokumen awal, sedangkan x-nonce request RSC sudah berbeda.
 */
const documentNonce = () => document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce ?? "";

export function PixelScripts({ ids }: { ids: PixelIds }) {
  const s = pixelSnippets(ids);
  // null di server; skrip afterInteractive baru disisipkan di browser.
  const nonce = useSyncExternalStore(noSubscribe, documentNonce, () => null);
  if (nonce === null) return null;
  return (
    <>
      {s.meta ? <Script id="pixel-meta" strategy="afterInteractive" nonce={nonce}>{s.meta}</Script> : null}
      {s.tiktok ? <Script id="pixel-tiktok" strategy="afterInteractive" nonce={nonce}>{s.tiktok}</Script> : null}
      {s.ga4 ? <Script id="pixel-ga4" strategy="afterInteractive" nonce={nonce}>{s.ga4}</Script> : null}
    </>
  );
}

type PixelWindow = {
  fbq?: (...args: unknown[]) => void;
  ttq?: { track: (name: string, props: object, opts: object) => void };
  gtag?: (...args: unknown[]) => void;
};
const pw = () => window as unknown as PixelWindow;

/** true bila stub tiap platform yang dikonfigurasi sudah terpasang (skrip afterInteractive datang belakangan). */
export function pixelReady(ids: PixelIds): boolean {
  const s = pixelSnippets(ids);
  const w = pw();
  return (!s.meta || !!w.fbq) && (!s.tiktok || !!w.ttq) && (!s.ga4 || !!w.gtag);
}

/** Kirim satu kejadian ke platform yang terpasang; diam bila tidak ada. */
export function firePixel(
  step: FunnelStep,
  payload: { eventId: string; value?: number; contentName?: string },
) {
  const ev = PIXEL_EVENTS[step];
  const w = pw();
  const props = {
    ...(payload.value != null ? { value: payload.value, currency: "IDR" } : {}),
    ...(payload.contentName ? { content_name: payload.contentName } : {}),
  };
  try {
    w.fbq?.("track", ev.meta, props, { eventID: payload.eventId });
    w.ttq?.track(ev.tiktok, props, { event_id: payload.eventId });
    w.gtag?.("event", ev.ga4, {
      ...props,
      ...(step === "PAID" ? { transaction_id: payload.eventId } : {}),
      ...(payload.contentName ? { items: [{ item_name: payload.contentName }] } : {}),
    });
  } catch {
    // pixel tidak boleh mengganggu booking
  }
}
