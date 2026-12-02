import { buildBookingIcs } from "@/lib/booking/calendar";
import { formatDateTime, formatRupiah, formatTime } from "@/lib/format";
import type { Locale, VisitorLocale } from "@/i18n/locales";
import { createTranslator } from "use-intl/core";

import customerEn from "../../../messages/en/customerNotify.json";
import en from "../../../messages/en/notify.json";
import customerId from "../../../messages/id/customerNotify.json";
import id from "../../../messages/id/notify.json";
import ja from "../../../messages/ja/notify.json";
import zh from "../../../messages/zh/notify.json";

import type { PushPayload } from "./push";
import type { ReminderOffset } from "./reminder-plan";

/**
 * Data yang dibutuhkan semua templat. Sengaja datar dan berisi string jadi,
 * supaya templat murni (tanpa I/O) dan bisa diuji tanpa database.
 */
export type BookingMessageData = {
  bookingId: string;
  merchantName: string;
  /** Nomor WhatsApp merchant (+62…) untuk dihubungi pelanggan, bila diisi. */
  merchantWhatsapp: string | null;
  customerName: string;
  customerWhatsapp: string;
  serviceName: string;
  servicePrice: number;
  startDatetime: string;
  endDatetime: string;
  /** Nama staf yang menangani, khusus paket Studio. */
  staffName?: string | null;
  /** Sewa lapangan: nama lapangan yang dipesan (menggantikan baris staf). */
  courtName?: string | null;
  /** URL absolut /pesanan/{token} milik pelanggan. */
  statusUrl: string;
  /** URL absolut daftar booking di dashboard merchant. */
  dashboardUrl: string;
  /** Nominal yang dibayar lewat gateway (DP, atau penuh). */
  amountDueNow: number;
  /** Sisa yang dibayar di tempat; 0 bila lunas lewat gateway. */
  amountDueOnSite: number;
  /** ISO expires_at: batas jawab (permintaan) atau batas bayar (disetujui). */
  respondBefore: string | null;
  /** True bila sisa di tempat sudah ditandai lunas. */
  paidOnSite?: boolean;
  /** Reservasi restoran: jumlah tamu, label meja ("D5"), catatan pelanggan. */
  partySize?: number | null;
  tableLabel?: string | null;
  customerNote?: string | null;
};

export type EmailMessage = {
  subject: string;
  text: string;
  html: string;
  /** content base64, diteruskan apa adanya ke Resend. */
  attachments?: { filename: string; content: string }[];
};

/** Penanda nama merchant di kalimat, agar nama ditebalkan tanpa menebak posisinya per bahasa. */
const MARK = "\u0000";
const CATALOG = { id, en, zh, ja };

/** Pesan ke pelanggan: namespace pengunjung, hanya id dan en. */
const CUSTOMER_CATALOG = { id: customerId, en: customerEn };

function translator(namespace: string, messages: object, locale: Locale) {
  // Kunci diperiksa lewat katalog id (messages.test.ts menjamin kunci identik); tipe global AppConfig tak cocok untuk namespace dinamis.
  const t = createTranslator({ locale, messages: { [namespace]: messages } as never, namespace: namespace as never });
  return t as unknown as (key: string, values?: Record<string, string | number>) => string;
}

/** Penerjemah tanpa request (cron, webhook): templat berjalan di luar React. Locale tak dikenal jatuh ke id. */
function tr(locale: Locale) {
  const known = CATALOG[locale] ? locale : "id";
  return translator("notify", CATALOG[known], known);
}

function trCustomer(locale: VisitorLocale) {
  const known = CUSTOMER_CATALOG[locale] ? locale : "id";
  return translator("customerNotify", CUSTOMER_CATALOG[known], known);
}

function when(data: BookingMessageData, locale: Locale = "id"): string {
  return `${formatDateTime(data.startDatetime, locale)} WIB`;
}

/** Nomor +62… menjadi tautan wa.me yang bisa diklik dari email/WA. */
export function waLink(e164: string): string {
  return `https://wa.me/${e164.replace(/\D/g, "")}`;
}

/** Sewa lapangan tidak memakai staf, jadi baris ini memuat lapangan atau staf. */
function staffLine(data: BookingMessageData, locale: Locale = "id"): string | null {
  const t = tr(locale);
  if (data.courtName) return t("line.court", { name: data.courtName });
  return data.staffName ? t("line.staff", { name: data.staffName }) : null;
}

/** "4 orang, Meja D5"; null bila bukan reservasi, jadi pesan lain tidak berubah. */
function seatLine(data: BookingMessageData, locale: Locale = "id"): string | null {
  if (data.partySize == null) return null;
  const t = tr(locale);
  return data.tableLabel
    ? t("line.seatTable", { count: data.partySize, table: data.tableLabel })
    : t("line.seat", { count: data.partySize });
}

function staffRow(data: BookingMessageData, locale: Locale): [string, string][] {
  const t = tr(locale);
  if (data.courtName) return [[t("rows.court"), data.courtName]];
  return data.staffName ? [[t("rows.staff"), data.staffName]] : [];
}

function noteLine(data: BookingMessageData, locale: Locale = "id"): string | null {
  return data.customerNote ? tr(locale)("line.note", { note: data.customerNote }) : null;
}

/** Baris tabel email; catatan hanya untuk merchant. */
function seatRows(data: BookingMessageData, withNote: boolean, locale: Locale): [string, string][] {
  const t = tr(locale);
  const rows: [string, string][] = [];
  if (data.partySize != null) rows.push([t("rows.guests"), t("rows.guestsValue", { count: data.partySize })]);
  if (data.tableLabel) rows.push([t("rows.table"), data.tableLabel]);
  if (withNote && data.customerNote) rows.push([t("rows.customerNote"), data.customerNote]);
  return rows;
}

function onSiteRow(data: BookingMessageData, locale: Locale): [string, string][] {
  return data.amountDueOnSite > 0 ? [[tr(locale)("rows.onSiteLeft"), formatRupiah(data.amountDueOnSite)]] : [];
}

function onSiteLine(data: BookingMessageData, locale: Locale = "id"): string | null {
  return data.amountDueOnSite > 0 ? tr(locale)("line.onSiteLeft", { amount: formatRupiah(data.amountDueOnSite) }) : null;
}

function deadline(data: BookingMessageData, locale: Locale = "id"): string | null {
  return data.respondBefore ? `${formatDateTime(data.respondBefore, locale)} WIB` : null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Kepala email ke merchant: logo Marky (PNG, karena Gmail tidak menampilkan
 * SVG) dari origin dashboard, plus "marky" sebagai teks supaya tetap terbaca
 * bila gambar diblokir. Email ke pelanggan tidak memakainya: itu atas nama
 * merchant.
 */
function brandHeader(data: BookingMessageData): string {
  const logo = `${new URL(data.dashboardUrl).origin}/brand/marky-email.png`;
  return `<p style="margin:0 0 16px"><img src="${escapeHtml(logo)}" width="24" height="24" alt="Marky" style="vertical-align:middle;border:0"> <strong style="letter-spacing:-0.05em">marky</strong></p>`;
}

/** Email ke merchant: ada booking baru yang DP-nya sudah dibayar. */
export function merchantPaidEmail(data: BookingMessageData, locale: Locale = "id"): EmailMessage {
  const t = tr(locale);
  const rows: [string, string][] = [
    [t("rows.service"), data.serviceName],
    [t("rows.schedule"), when(data, locale)],
    ...staffRow(data, locale),
    ...seatRows(data, true, locale),
    [t("rows.customer"), data.customerName],
    [t("rows.whatsapp"), data.customerWhatsapp],
    [t("rows.paid"), formatRupiah(data.amountDueNow)],
    ...onSiteRow(data, locale),
  ];

  const intro = t("paid.intro", { merchant: data.merchantName });
  const text = [
    intro,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    t("footer.chat", { url: waLink(data.customerWhatsapp) }),
    t("footer.viewDashboard", { url: data.dashboardUrl }),
  ].join("\n");

  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#18181b">${brandHeader(data)}
<p>${escapeHtml(t("paid.intro", { merchant: MARK })).replace(MARK, () => `<strong>${escapeHtml(data.merchantName)}</strong>`)}</p>
<table style="border-collapse:collapse">${rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:4px 16px 4px 0;color:#71717a">${escapeHtml(label)}</td><td style="padding:4px 0">${escapeHtml(value)}</td></tr>`,
    )
    .join("")}</table>
<p><a href="${escapeHtml(waLink(data.customerWhatsapp))}">${t("footer.chatLink")}</a> · <a href="${escapeHtml(data.dashboardUrl)}">${t("footer.openDashboardLink")}</a></p>
</div>`;

  return {
    subject: t("paid.subject", {
      customer: data.customerName,
      service: data.serviceName,
      when: formatDateTime(data.startDatetime, locale),
    }),
    text,
    html,
  };
}

/** WhatsApp ke merchant: versi ringkas dari email di atas. */
export function merchantPaidWhatsapp(data: BookingMessageData, locale: Locale = "id"): string {
  const t = tr(locale);
  return [
    `*${t("paid.title")}*`,
    `${data.serviceName} · ${when(data, locale)}`,
    staffLine(data, locale),
    seatLine(data, locale),
    noteLine(data, locale),
    t("line.customer", { name: data.customerName, phone: data.customerWhatsapp }),
    t("line.paid", { amount: formatRupiah(data.amountDueNow) }),
    onSiteLine(data, locale),
    "",
    data.dashboardUrl,
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/** WhatsApp ke pelanggan: konfirmasi pembayaran + tautan bukti. */
export function customerPaidWhatsapp(data: BookingMessageData, locale: VisitorLocale = "id"): string {
  const t = trCustomer(locale);
  return compact([
    t(data.amountDueOnSite > 0 ? "paid.introDeposit" : "paid.intro", names(data)),
    "",
    t("line.schedule", { when: when(data, locale) }),
    staffLine(data, locale),
    seatLine(data, locale),
    "",
    t("paid.details", { url: data.statusUrl }),
    contactLine(data, t, "line.questions"),
  ]);
}

/** WhatsApp ke pelanggan sehari sebelum atau pagi hari jadwal (paket Pro ke atas). */
export function customerReminderWhatsapp(
  data: BookingMessageData,
  offset: ReminderOffset,
  locale: VisitorLocale = "id",
): string {
  const t = trCustomer(locale);
  return compact([
    t(offset === "SAME_DAY" ? "reminder.introSameDay" : "reminder.introDayBefore", names(data)),
    "",
    when(data, locale),
    staffLine(data, locale),
    data.amountDueOnSite > 0 && !data.paidOnSite
      ? t("line.payOnSite", { amount: formatRupiah(data.amountDueOnSite) })
      : null,
    "",
    t("reminder.details", { url: data.statusUrl }),
    contactLine(data, t, "reminder.reschedule"),
  ]);
}

/** Email pengingat ke pelanggan, dengan lampiran booking.ics. */
export function customerReminderEmail(
  data: BookingMessageData,
  offset: ReminderOffset,
  locale: VisitorLocale = "id",
): EmailMessage {
  const t = trCustomer(locale);
  // Tanpa tanda bintang WhatsApp; isi sama, ditambah tautan detail.
  const text = customerReminderWhatsapp(data, offset, locale).replace(/\*/g, "");
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#18181b">${text
    .split("\n")
    .map((line) => (line ? `<p style="margin:0">${escapeHtml(line)}</p>` : "<br>"))
    .join("")}
<p><a href="${escapeHtml(data.statusUrl)}">${escapeHtml(t("reminder.viewDetails"))}</a></p>
</div>`;
  const ics = buildBookingIcs({
    uid: data.bookingId,
    title: t("reminder.calendarTitle", { service: data.serviceName, merchant: data.merchantName }),
    startUtc: data.startDatetime,
    endUtc: data.endDatetime,
    location: data.merchantName,
  });
  return {
    subject: t(offset === "SAME_DAY" ? "reminder.subjectSameDay" : "reminder.subjectDayBefore", {
      service: data.serviceName,
    }),
    text,
    html,
    attachments: [{ filename: "booking.ics", content: Buffer.from(ics, "utf8").toString("base64") }],
  };
}

export function customerReminderPush(
  data: BookingMessageData,
  offset: ReminderOffset,
  locale: VisitorLocale = "id",
): PushPayload {
  const t = trCustomer(locale);
  return {
    title: t("push.title", { service: data.serviceName }),
    body: t(offset === "SAME_DAY" ? "push.bodySameDay" : "push.bodyDayBefore", {
      time: formatTime(data.startDatetime),
      merchant: data.merchantName,
    }),
    // Path saja: sw.js hanya membuka origin sendiri, jadi URL absolut ke domain Marky gagal di domain merchant.
    url: new URL(data.statusUrl).pathname,
    tag: `booking-${data.bookingId}`,
  };
}

/** Argumen pembuka pesan pelanggan: nama pelanggan, layanan, merchant. */
function names(data: BookingMessageData) {
  return { customer: data.customerName, service: data.serviceName, merchant: data.merchantName };
}

function contactLine(data: BookingMessageData, t: ReturnType<typeof trCustomer>, key: string): string | null {
  return data.merchantWhatsapp ? t(key, { merchant: data.merchantName, url: waLink(data.merchantWhatsapp) }) : null;
}

function compact(lines: (string | null)[]): string {
  return lines.filter((line) => line !== null).join("\n");
}

/** Email ke merchant: booking bayar di tempat langsung terkonfirmasi. */
export function merchantConfirmedEmail(data: BookingMessageData, locale: Locale = "id"): EmailMessage {
  const t = tr(locale);
  const rows: [string, string][] = [
    [t("rows.service"), data.serviceName],
    [t("rows.schedule"), when(data, locale)],
    ...staffRow(data, locale),
    ...seatRows(data, true, locale),
    [t("rows.customer"), data.customerName],
    [t("rows.whatsapp"), data.customerWhatsapp],
    ...(data.amountDueOnSite > 0
      ? ([[t("rows.payOnSite"), formatRupiah(data.amountDueOnSite)]] as [string, string][])
      : []),
  ];
  return simpleEmail(
    t("confirmed.subject", {
      customer: data.customerName,
      service: data.serviceName,
      when: formatDateTime(data.startDatetime, locale),
    }),
    t(data.amountDueOnSite > 0 ? "confirmed.introOnSite" : "confirmed.intro", { merchant: data.merchantName }),
    rows,
    data,
    locale,
  );
}

/** Email ke merchant: ada permintaan booking yang perlu dijawab. */
export function merchantRequestedEmail(data: BookingMessageData, locale: Locale = "id"): EmailMessage {
  const t = tr(locale);
  const due = deadline(data, locale);
  const rows: [string, string][] = [
    [t("rows.service"), data.serviceName],
    [t("rows.schedule"), when(data, locale)],
    ...staffRow(data, locale),
    ...seatRows(data, true, locale),
    [t("rows.customer"), data.customerName],
    [t("rows.whatsapp"), data.customerWhatsapp],
    ...(due ? ([[t("rows.respondBy"), due]] as [string, string][]) : []),
  ];
  return simpleEmail(
    t("requested.subject", {
      customer: data.customerName,
      service: data.serviceName,
      when: formatDateTime(data.startDatetime, locale),
    }),
    t("requested.intro", { merchant: data.merchantName }),
    rows,
    data,
    locale,
  );
}

function simpleEmail(
  subject: string,
  intro: string,
  rows: [string, string][],
  data: BookingMessageData,
  locale: Locale = "id",
): EmailMessage {
  const t = tr(locale);
  const text = [
    intro,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    t("footer.chat", { url: waLink(data.customerWhatsapp) }),
    t("footer.openDashboard", { url: data.dashboardUrl }),
  ].join("\n");
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#18181b">${brandHeader(data)}
<p>${escapeHtml(intro)}</p>
<table style="border-collapse:collapse">${rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:4px 16px 4px 0;color:#71717a">${escapeHtml(label)}</td><td style="padding:4px 0">${escapeHtml(value)}</td></tr>`,
    )
    .join("")}</table>
<p><a href="${escapeHtml(waLink(data.customerWhatsapp))}">${t("footer.chatLink")}</a> | <a href="${escapeHtml(data.dashboardUrl)}">${t("footer.openDashboardLink")}</a></p>
</div>`;
  return { subject, text, html };
}

export function merchantConfirmedWhatsapp(data: BookingMessageData, locale: Locale = "id"): string {
  const t = tr(locale);
  return compact([
    `*${t("confirmed.title")}*`,
    `${data.serviceName}, ${when(data, locale)}`,
    staffLine(data, locale),
    seatLine(data, locale),
    noteLine(data, locale),
    t("line.customer", { name: data.customerName, phone: data.customerWhatsapp }),
    data.amountDueOnSite > 0 ? t("line.payOnSite", { amount: formatRupiah(data.amountDueOnSite) }) : null,
    "",
    data.dashboardUrl,
  ]);
}

export function customerConfirmedWhatsapp(data: BookingMessageData, locale: VisitorLocale = "id"): string {
  const t = trCustomer(locale);
  return compact([
    t("confirmed.intro", names(data)),
    "",
    t("line.schedule", { when: when(data, locale) }),
    staffLine(data, locale),
    seatLine(data, locale),
    data.amountDueOnSite > 0 ? t("line.payOnSite", { amount: formatRupiah(data.amountDueOnSite) }) : null,
    "",
    t("confirmed.details", { url: data.statusUrl }),
    contactLine(data, t, "line.questions"),
  ]);
}

export function merchantRequestedWhatsapp(data: BookingMessageData, locale: Locale = "id"): string {
  const t = tr(locale);
  const due = deadline(data, locale);
  return compact([
    `*${t("requested.title")}*`,
    `${data.serviceName}, ${when(data, locale)}`,
    staffLine(data, locale),
    seatLine(data, locale),
    noteLine(data, locale),
    t("line.customer", { name: data.customerName, phone: data.customerWhatsapp }),
    due ? t("line.respondBy", { when: due }) : null,
    "",
    t("footer.decide", { url: data.dashboardUrl }),
  ]);
}

export function customerApprovedWhatsapp(data: BookingMessageData, locale: VisitorLocale = "id"): string {
  const t = trCustomer(locale);
  const due = deadline(data, locale);
  return compact([
    t("approved.intro", names(data)),
    "",
    t("line.schedule", { when: when(data, locale) }),
    staffLine(data, locale),
    seatLine(data, locale),
    t("approved.payNow", { amount: formatRupiah(data.amountDueNow) }),
    onSiteLine(data, locale),
    due ? t("approved.deadline", { when: due }) : null,
    "",
    t("approved.payHere", { url: data.statusUrl }),
    contactLine(data, t, "line.questions"),
  ]);
}

export function customerRejectedWhatsapp(data: BookingMessageData, locale: VisitorLocale = "id"): string {
  const t = trCustomer(locale);
  return compact([t("rejected.intro", names(data)), "", contactLine(data, t, "rejected.contact")]);
}

function rescheduledLine(data: BookingMessageData, oldStart: string, locale: Locale): string {
  return tr(locale)("rescheduled.line", {
    customer: data.customerName,
    service: data.serviceName,
    from: formatDateTime(oldStart, locale),
    to: formatDateTime(data.startDatetime, locale),
  });
}

function cancelledLine(data: BookingMessageData, locale: Locale): string {
  return tr(locale)("cancelled.line", {
    customer: data.customerName,
    service: data.serviceName,
    when: formatDateTime(data.startDatetime, locale),
  });
}

export function merchantRescheduledWhatsapp(data: BookingMessageData, oldStart: string, locale: Locale = "id"): string {
  return `${rescheduledLine(data, oldStart, locale)}\n\n${tr(locale)("footer.viewDashboard", { url: data.dashboardUrl })}`;
}

export function merchantRescheduledEmail(data: BookingMessageData, oldStart: string, locale: Locale = "id"): EmailMessage {
  return simpleEmail(
    tr(locale)("rescheduled.subject", { service: data.serviceName }),
    rescheduledLine(data, oldStart, locale).replace(/\*/g, ""),
    [],
    data,
    locale,
  );
}

export function merchantCustomerCancelledWhatsapp(data: BookingMessageData, locale: Locale = "id"): string {
  return `${cancelledLine(data, locale)}\n\n${tr(locale)("footer.viewDashboard", { url: data.dashboardUrl })}`;
}

export function merchantCustomerCancelledEmail(data: BookingMessageData, locale: Locale = "id"): EmailMessage {
  return simpleEmail(
    tr(locale)("cancelled.subject", { service: data.serviceName }),
    cancelledLine(data, locale).replace(/\*/g, ""),
    [],
    data,
    locale,
  );
}
