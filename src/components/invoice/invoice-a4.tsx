/* eslint-disable @next/next/no-img-element -- logo dari Storage, harus ikut tercetak. */
import type { VisitorLocale } from "@/i18n/locales";
import { invoiceDocText } from "@/i18n/visitor-text";
import { formatDate, formatRupiah, formatTime } from "@/lib/format";
import type { InvoiceDoc } from "@/lib/invoice/doc";
import { publicMediaUrl } from "@/lib/media/url";

import { STAMP_KEY, TITLE_KEY } from "./labels";

const STAMP_CLASS: Record<NonNullable<InvoiceDoc["stamp"]>, string> = {
  Lunas: "text-[#17603d]",
  "DP dibayar": "text-[#7a4a00]",
  Dibatalkan: "text-[#b42318]",
};

/** "19 Nov 2026, 14.08 WIB" */
const when = (iso: string, locale: VisitorLocale) =>
  `${formatDate(iso, locale)}, ${formatTime(iso).replace(":", ".")} WIB`;

const label = "m-0 text-[13px] font-medium text-neutral-600";

/**
 * Invoice A4 (K3): kode booking menonjol dalam kotak berbingkai dengan cap
 * status. Selalu putih untuk cetak; tidak memakai tema merchant.
 */
export function InvoiceA4({ doc }: { doc: InvoiceDoc }) {
  const { seller } = doc;
  const t = invoiceDocText(doc.locale);
  return (
    <article
      data-invoice-a4
      className="mx-auto flex min-h-[1123px] w-full max-w-[794px] flex-col gap-7 bg-white px-4 py-6 text-[13px] text-neutral-950 sm:px-14 sm:py-12"
    >
      <style>{`@media print { @page { size: A4; margin: 12mm } [data-invoice-a4] { min-height: 0 !important; max-width: none !important; padding: 0 !important } }`}</style>{/* i18n-ignore: CSS */}
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div className="flex items-center gap-3.5">
          {seller.logo_path ? (
            <img src={publicMediaUrl(seller.logo_path)} alt="" className="max-h-12 max-w-32 object-contain" />
          ) : null}
          <div className="flex flex-col gap-0.5">
            <strong className="text-[17px]">{seller.name}</strong>
            {seller.address ? <span className="text-neutral-600">{seller.address}</span> : null}
            {seller.contact ? <span className="text-neutral-600">{seller.contact}</span> : null}
            {seller.tax_id ? <span className="text-neutral-600">{t("taxId")} {seller.tax_id}</span> : null}
          </div>
        </div>
        <div className="flex flex-col gap-1 sm:items-end">
          <h1 className="m-0 text-[26px] font-bold tracking-tight">{t(TITLE_KEY[doc.title])}</h1>
          {doc.number ? (
            <span>
              {t("number")} <span className="font-mono font-semibold tabular-nums">{doc.number}</span>
            </span>
          ) : null}
          <span className="text-neutral-600">
            {doc.number ? t("issued") : t("created")} {when(doc.issuedAt, doc.locale)}
          </span>
        </div>
      </header>

      <section
        aria-labelledby="inv-kode"
        className="flex flex-wrap items-center justify-between gap-6 rounded-[14px] border-2 border-neutral-950 px-6 py-5"
      >
        <div className="flex flex-col gap-1">
          <h2 id="inv-kode" className={label}>
            {doc.kind === "booking" ? t("bookingCode") : t("orderCode")}
          </h2>
          <span className="font-mono text-[40px] leading-[1.1] font-semibold tracking-wide tabular-nums">{doc.code}</span>
          <span className="text-neutral-600">{t("showCode")}</span>
        </div>
        {doc.stamp ? (
          <span
            className={`-rotate-6 rounded-[10px] border-[3px] border-current px-[18px] py-1.5 text-[22px] font-bold ${STAMP_CLASS[doc.stamp]}`}
          >
            {t(STAMP_KEY[doc.stamp])}
          </span>
        ) : null}
      </section>

      <section className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <h2 className={`${label} mb-1`}>{t("billedTo")}</h2>
          <strong className="text-[15px]">{doc.customer.name}</strong>
          {doc.customer.whatsapp ? <span>
              {t("whatsapp")} {doc.customer.whatsapp}
            </span> : null}
        </div>
        {doc.schedule ? (
          <div className="flex flex-col gap-1">
            <h2 className={`${label} mb-1`}>{t("schedule")}</h2>
            <strong className="text-[15px]">{doc.schedule.day}</strong>
            <span>{doc.schedule.time}</span>
            {doc.resource ? <span>{doc.resource}</span> : null}
          </div>
        ) : null}
      </section>

      <table className="w-full border-collapse [&_td]:py-2 [&_td]:align-top [&_th]:py-2 [&_th]:text-left">
        <thead>
          <tr className="border-b border-neutral-950 text-xs text-neutral-600">
            <th scope="col" className="font-medium">
              {t("details")}
            </th>
            <th scope="col" className="font-medium !text-right">
              {t("amount")}
            </th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i} className="border-b border-neutral-200">
              <td>
                {l.label}
                {l.detail ? <span className="block text-neutral-600">{l.detail}</span> : null}
              </td>
              <td className="text-right font-mono tabular-nums">{formatRupiah(l.amount)}</td>
            </tr>
          ))}
          <tr>
            <td className="font-semibold">{t("total")}</td>
            <td className="text-right font-mono font-semibold tabular-nums">{formatRupiah(doc.total)}</td>
          </tr>
          {doc.paid ? (
            <tr>
              <td>
                {doc.paid.label}
                {doc.paid.at ? `, ${when(doc.paid.at, doc.locale)}` : ""}
              </td>
              <td className="text-right font-mono tabular-nums">{formatRupiah(doc.paid.amount)}</td>
            </tr>
          ) : null}
          {doc.stamp !== "Dibatalkan" ? (
            <tr className="border-t border-neutral-950">
              <td className="font-semibold">{doc.paid ? t("restOnSite") : t("unpaid")}</td>
              <td className="text-right font-mono font-semibold tabular-nums">{formatRupiah(doc.rest)}</td>
            </tr>
          ) : null}
        </tbody>
      </table>

      {doc.paymentRef || doc.statusUrl ? (
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-neutral-700">
          {doc.paymentRef ? (
            <>
              <dt className="text-neutral-600">{t("paymentId")}</dt>
              <dd className="m-0 font-mono break-all">{doc.paymentRef}</dd>
            </>
          ) : null}
          {doc.statusUrl ? (
            <>
              <dt className="text-neutral-600">{t("bookingPage")}</dt>
              <dd className="m-0 break-all">{doc.statusUrl.replace(/^https?:\/\//, "")}</dd>
            </>
          ) : null}
        </dl>
      ) : null}

      <footer className="mt-auto flex flex-wrap justify-between gap-4 border-t border-neutral-200 pt-4 text-xs text-neutral-600">
        <span className="whitespace-pre-line">{doc.footer ?? ""}</span>
        <span>{t("madeWith")}</span>
      </footer>
    </article>
  );
}
