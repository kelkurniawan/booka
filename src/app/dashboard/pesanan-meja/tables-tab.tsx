"use client";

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
  const [count, setCount] = useState("");
  const { pending, run } = useAction();

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => createTables(Number(count)), "Meja dibuat", () => setCount(""));
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium">
          Buat beberapa meja sekaligus
          <Input
            className="w-32"
            inputMode="numeric"
            placeholder="Jumlah"
            value={count}
            onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))}
          />
        </label>
        <Button type="submit" disabled={pending || !count}>
          Buat meja
        </Button>
      </form>
      <p className="text-muted-foreground text-sm">
        {tables.length} meja. Ubah nama, kursi, dan posisi di{" "}
        <Link href={ROUTES.floorPlan} className="text-foreground underline underline-offset-4">
          Denah meja
        </Link>{" "}
        (tampil saat cara hitung reservasi memakai denah meja).
      </p>

      {tables.length > 0 ? (
        <>
          <div>
            <Button asChild variant="outline">
              <Link href={`${ROUTES.tableOrders}/cetak`} target="_blank">
                Cetak semua QR
              </Link>
            </Button>
          </div>
          <Card>
            <CardContent>
              <ul className="divide-y">
                {tables.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{t.name}</p>
                      <p className="text-muted-foreground text-sm">
                        {t.areaName}
                        {t.active ? "" : " · Tidak menerima pesanan"}
                      </p>
                    </div>
                    <Button asChild variant="ghost">
                      <a href={ROUTES.tableMenu(t.qrToken)} target="_blank" rel="noreferrer">
                        Buka
                      </a>
                    </Button>
                    <Button asChild variant="ghost">
                      <Link href={`${ROUTES.tableOrders}/cetak?meja=${t.id}`} target="_blank">
                        Cetak
                      </Link>
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm(`Ganti QR ${t.name}? QR yang sudah dicetak tidak akan berlaku lagi.`)) {
                          run(() => regenerateQr(t.id), "QR diganti. Cetak ulang QR meja ini.");
                        }
                      }}
                    >
                      Ganti QR
                    </Button>
                    <Button variant="outline" disabled={pending} onClick={() => run(() => setTableOrdering(t.id, !t.active))}>
                      {t.active ? "Nonaktifkan" : "Aktifkan"}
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
