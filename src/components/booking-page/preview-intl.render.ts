// Dijalankan preview-intl.test.ts sebagai proses terpisah tanpa kondisi react-server, karena
// react-dom/server dan hook klien tidak tersedia di bawah --conditions=react-server.
// Mensimulasikan dashboard berbahasa zh (katalog merchant saja) yang merender komponen pengunjung.
import { NextIntlClientProvider } from "next-intl";
import { createElement as h, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { loadMessages, MERCHANT_NAMESPACES } from "@/i18n/messages";

import { DemoRibbon } from "./demo-ribbon";
import { BookingFaqSection } from "./faq-section";
import { StaffPicker } from "./staff-picker";
import { BookingStepIndicator } from "./step-indicator";
import { VisitorPreviewIntl } from "./preview-intl";

const wrapped = process.argv[2] === "wrapped";
const errors: string[] = [];
console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));

const faq = { id: "f1", merchant_id: "m1", question: "Q", answer: "A", sort_order: 0, created_at: "" };
const visitor: ReactNode = [
  h(DemoRibbon, { key: "r", isDemo: true }),
  h(DemoRibbon, { key: "r0", isDemo: false }),
  h(BookingStepIndicator, { key: "s", current: 1 }),
  h(BookingFaqSection, { key: "f", faqs: [faq] as never }),
  h(StaffPicker, { key: "p", staff: [], selectedId: null, onSelect: () => {}, nearest: {}, todayISO: "", forceStatic: true }),
];

const main = async () => {
  const zh = await loadMessages("zh", MERCHANT_NAMESPACES);
  let html = "";
  try {
    html = renderToStaticMarkup(
      h(NextIntlClientProvider, {
        locale: "zh",
        messages: zh,
        timeZone: "Asia/Jakarta",
        children: wrapped ? h(VisitorPreviewIntl, { children: visitor }) : visitor,
      }),
    );
  } catch (error) {
    errors.push(String(error));
  }
  process.stdout.write(JSON.stringify({ html, errors }));
};
void main();
