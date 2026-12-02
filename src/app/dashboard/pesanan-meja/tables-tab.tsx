"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/lib/routes";

import { createTables, regenerateQr, setTableOrdering } from "./actions";
import { useAction } from "./use-action";

export type TableRow = { id: string; name: string; areaName: string; qrToken: string; active: boolean };

export function TablesTab({ tables }: { tables: TableRow[] }) {
  const t = useTranslations("tableOrders.tables");
  const [count, setCount] = useState("");
  const { pending, run } = useAction();

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => createTables(Number(count)), t("created"), () => setCount(""));
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t("createLabel")}
          <Input
            className="w-32"
            inputMode="numeric"
            placeholder={t("countPlaceholder")}
            value={count}
            onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))}
          />
        </label>
        <Button type="submit" disabled={pending || !count}>
          {t("createSubmit")}
        </Button>
      </form>
      <p className="text-muted-foreground text-sm">
        {t.rich("summary", {
          count: tables.length,
          link: (chunks) => (
            <Link href={ROUTES.floorPlan} className="text-foreground underline underline-offset-4">
              {chunks}
            </Link>
          ),
        })}
      </p>

      {tables.length > 0 ? (
        <>
          <div>
            <Button asChild variant="outline">
              <Link href={`${ROUTES.tableOrders}/cetak`} target="_blank">
                {t("printAll")}
              </Link>
            </Button>
          </div>
          <Card>
            <CardContent>
              <ul className="divide-y">
                {tables.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center gap-2 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{row.name}</p>
                      <p className="text-muted-foreground text-sm">
                        {row.areaName}
                        {row.active ? "" : t("notOrdering")}
                      </p>
                    </div>
                    <Button asChild variant="ghost">
                      <a href={ROUTES.tableMenu(row.qrToken)} target="_blank" rel="noreferrer">
                        {t("open")}
                      </a>
                    </Button>
                    <Button asChild variant="ghost">
                      <Link href={`${ROUTES.tableOrders}/cetak?meja=${row.id}`} target="_blank">
                        {t("print")}
                      </Link>
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm(t("confirmRegenerate", { name: row.name }))) {
                          run(() => regenerateQr(row.id), t("regenerated"));
                        }
                      }}
                    >
                      {t("regenerate")}
                    </Button>
                    <Button variant="outline" disabled={pending} onClick={() => run(() => setTableOrdering(row.id, !row.active))}>
                      {row.active ? t("deactivate") : t("activate")}
                    </Button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
