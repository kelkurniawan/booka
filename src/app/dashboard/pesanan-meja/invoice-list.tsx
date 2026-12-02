import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate, formatRupiah } from "@/lib/format";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

type Row = {
  id: string;
  number: string;
  issued_at: string;
  orders: { code: string; table_label: string; total: number; status: string };
  order_payments: { reference: string; gateway_transaction_id: string | null } | null;
};

const COLUMNS =
  "id, number, issued_at, orders!inner(code, table_label, total, status), order_payments(reference, gateway_transaction_id)";

/** Huruf, angka, tanda hubung, dan garis bawah saja: nilainya masuk ke filter PostgREST. */
const SAFE_QUERY = /[^A-Za-z0-9_-]/g;

export async function InvoiceList({ merchantId, query }: { merchantId: string; query: string }) {
  const t = await getTranslations("tableOrders.invoices");
  const locale = await getLocale();
  const supabase = await createClient();
  const q = query.replace(SAFE_QUERY, "").slice(0, 60);
  let paymentIds: string[] = [];
  if (q) {
    // Cari juga lewat ID pembayaran (milik kita atau milik gateway).
    const { data, error } = await supabase
      .from("order_payments")
      .select("id")
      .eq("merchant_id", merchantId)
      .or(`reference.ilike.%${q}%,gateway_transaction_id.ilike.%${q}%`)
      .limit(50);
    if (error) throw new Error("Gagal mencari invoice.");
    paymentIds = data.map((p) => p.id);
  }

  let request = supabase.from("invoices").select(COLUMNS).eq("merchant_id", merchantId);
  if (q) {
    request = request.or(
      [`number.ilike.%${q}%`, ...(paymentIds.length ? [`payment_id.in.(${paymentIds.join(",")})`] : [])].join(","),
    );
  }
  const { data, error } = await request.order("issued_at", { ascending: false }).limit(50);
  if (error) throw new Error("Gagal memuat invoice.");
  const rows = data as unknown as Row[];

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <form className="flex gap-2" action={ROUTES.tableOrders}>
        <input type="hidden" name="tab" value="invoice" />
        <Input name="q" defaultValue={q} aria-label={t("searchAria")} placeholder={t("searchPlaceholder")} />
        <Button type="submit" variant="outline">
          {t("search")}
        </Button>
      </form>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {q ? t("noMatch") : t("emptyState")}
        </p>
      ) : (
        <ul className="divide-y">
          {rows.map((row) => (
            <li key={row.id}>
              <Link
                href={`${ROUTES.tableOrders}/invoice/${row.id}`}
                className="hover:bg-muted flex min-h-14 flex-wrap items-center justify-between gap-2 py-2"
              >
                <span>
                  <span className="block text-sm font-medium">{row.number}</span>
                  <span className="text-muted-foreground block text-sm">
                    {formatDate(row.issued_at, locale)} · {row.orders.table_label} · {row.orders.code}
                    {row.orders.status === "CANCELLED" ? ` · ${t("cancelled")}` : ""}
                  </span>
                  <span className="text-muted-foreground block text-xs break-all">{row.order_payments?.reference}</span>
                </span>
                <span className="text-sm tabular-nums">{formatRupiah(row.orders.total)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {rows.length === 50 ? (
        <p className="text-muted-foreground text-sm">{t("limit", { count: 50 })}</p>
      ) : null}
    </div>
  );
}
