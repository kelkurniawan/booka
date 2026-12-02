/* eslint-disable @next/next/no-img-element -- QR berupa data URL. */
import { getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import QRCode from "qrcode";

import { requireMerchant } from "@/lib/auth/session";
import { ROUTES } from "@/lib/routes";
import { siteUrl } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";

import { PrintButton } from "@/components/orders/print-button";

import { parsePrintTableParam } from "./table-param";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("tableOrders.print"))("title") };
}

export default async function PrintQrPage({ searchParams }: { searchParams: Promise<{ meja?: string | string[] }> }) {
  const t = await getTranslations("tableOrders.print");
  const { user, merchant } = await requireMerchant();
  const meja = parsePrintTableParam((await searchParams).meja);
  if (meja === null) notFound();
  const supabase = await createClient();

  let query = supabase.from("dining_tables").select("id, name, qr_token").eq("merchant_id", user.id);
  if (meja) query = query.eq("id", meja);
  const { data, error } = await query.order("sort_order").order("name");
  if (error) throw new Error("Gagal memuat meja.");

  const cards = await Promise.all(
    data.map(async (table) => ({
      ...table,
      qr: await QRCode.toDataURL(new URL(ROUTES.tableMenu(table.qr_token), siteUrl()).toString(), {
        width: 480,
        margin: 1,
      }),
    })),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="print:hidden">
        <PrintButton label={t("print")} />
      </div>
      {cards.length === 0 ? <p className="text-sm">{t("noTables")}</p> : null}
      <ul className="grid grid-cols-2 gap-4 lg:grid-cols-3 print:grid-cols-2">
        {cards.map((c) => (
          <li
            key={c.id}
            className="flex break-inside-avoid flex-col items-center rounded-lg border bg-white p-4 text-center text-black"
          >
            <p className="text-sm">{merchant.full_name ?? merchant.username}</p>
            <img src={c.qr} alt={t("qrAlt", { name: c.name })} className="w-full max-w-60" />
            <p className="text-2xl font-bold">{c.name}</p>
            <p className="text-sm">{t("scan")}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
