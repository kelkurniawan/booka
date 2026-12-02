import { useTranslations } from "next-intl";

/** Tabel cadangan setiap grafik, tersembunyi dalam <details>. */
export function DataTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string[];
  rows: (string | number)[][];
}) {
  const t = useTranslations("analytics.card");
  if (rows.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="text-muted-foreground hover:text-foreground flex min-h-11 cursor-pointer items-center text-xs">
        {t("viewAsTable")}
      </summary>
      <div className="overflow-x-auto">
        <table className="w-full text-left tabular-nums">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={h} scope="col" className={`text-muted-foreground border-b px-2 py-1.5 text-xs font-medium whitespace-nowrap ${i > 0 ? "text-right" : ""}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) =>
                  j === 0 ? (
                    <th key={j} scope="row" className="border-b px-2 py-1.5 font-normal whitespace-nowrap">{c}</th>
                  ) : (
                    <td key={j} className="border-b px-2 py-1.5 text-right whitespace-nowrap">{c}</td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
