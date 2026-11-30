import { formatRupiah, toJakartaWallClock } from "@/lib/format";
import type { InvoiceDoc } from "@/lib/invoice/doc";

const num = (v: number) => v.toLocaleString("id-ID");
const pad = (n: number) => String(n).padStart(2, "0");

/** "21/11/26 11.32" jam Jakarta. */
function shortDateTime(iso: string): string {
  const p = toJakartaWallClock(iso);
  return `${pad(p.day)}/${pad(p.month + 1)}/${pad(p.year % 100)} ${pad(p.hour)}.${pad(p.minute)}`;
}

function Line({ left, right, strong }: { left: string; right: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${strong ? "font-semibold" : ""}`}>
      <span className="shrink-0">{left}</span>
      <span className="min-w-0 text-right break-words">{right}</span>
    </div>
  );
}

const Rule = () => <hr className="my-2 border-0 border-t border-dashed border-neutral-950" />;

/**
 * Struk kasir (K4): satu kolom monospace, tanpa logo dan warna, lebar
 * mengikuti kertas thermal. Dipakai booking dan pesanan meja.
 */
export function Receipt({ doc, width }: { doc: InvoiceDoc; width: 80 | 58 }) {
  const subtotal = doc.lines.reduce((sum, l) => sum + l.amount, 0);
  return (
    <article
      aria-label={doc.title}
      data-receipt
      className={`mx-auto flex flex-col self-start bg-white font-mono leading-normal text-neutral-950 ${
        width === 80 ? "w-[302px] px-3.5 py-4 text-xs" : "w-[219px] px-2.5 py-3.5 text-[11px]"
      }`}
    >
      {/* `size` tidak menerima panjang + auto; tinggi 297mm (sepanjang A4) cukup untuk struk biasa, sisa gulungan dipotong printer. */}
      <style>{`@media print { @page { size: ${width}mm 297mm; margin: 2mm } [data-receipt] { width: 100% !important; padding: 0 !important } }`}</style>
      <div className="flex flex-col gap-0.5 text-center">
        <strong className="font-semibold">{doc.seller.name}</strong>
        {doc.seller.address ? <span>{doc.seller.address}</span> : null}
        {doc.seller.contact ? <span>{doc.seller.contact}</span> : null}
        {doc.seller.tax_id ? <span>NPWP {doc.seller.tax_id}</span> : null}
      </div>
      <Rule />
      {doc.number ? <Line left="No" right={doc.number} /> : <p className="text-center font-semibold">{doc.title}</p>}
      <Line left="Tanggal" right={shortDateTime(doc.issuedAt)} />
      <Line left="Kode" right={doc.code} />
      {doc.resource ? (
        doc.kind === "order" ? <Line left="Meja" right={doc.resource} /> : <p>{doc.resource}</p>
      ) : null}
      <Line left="Pelanggan" right={doc.customer.name} />
      <Rule />
      {doc.lines.map((l, i) =>
        l.detail ? (
          <div key={i} className="flex flex-col">
            <span>{l.label}</span>
            <Line left={l.detail} right={num(l.amount)} />
          </div>
        ) : (
          <Line key={i} left={l.label} right={num(l.amount)} />
        ),
      )}
      <Rule />
      {doc.tax ? (
        <>
          <Line left="Subtotal" right={num(subtotal)} />
          <Line left={doc.tax.label} right={num(doc.tax.amount)} />
        </>
      ) : null}
      <Line left="Total" right={formatRupiah(doc.total)} strong />
      {doc.kind === "booking" ? (
        <>
          {doc.paid ? <Line left="Dibayar" right={num(doc.paid.amount)} /> : null}
          {doc.stamp !== "Dibatalkan" ? (
            <Line left={doc.paid ? "Sisa di tempat" : "Belum dibayar"} right={num(doc.rest)} />
          ) : null}
        </>
      ) : null}
      <Rule />
      {doc.paid ? <Line left="Bayar" right={doc.paid.method} /> : null}
      <Line left="Status" right={doc.stamp ?? "Belum dibayar"} />
      <Rule />
      <div className="flex flex-col gap-0.5 text-center">
        <span className="whitespace-pre-line">{doc.footer ?? "Terima kasih"}</span>
        <span>Dibuat lewat Marky</span>
      </div>
    </article>
  );
}
