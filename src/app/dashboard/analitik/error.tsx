"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";

/** Papan Kosong, keadaan Gagal: seluruh halaman gagal (bagian yang gagal sendiri punya PartBoundary). */
export default function AnalyticsError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error("[analitik] halaman gagal dimuat", error);
  }, [error]);
  return (
    <div role="alert" className="bg-card flex flex-wrap items-center gap-3 rounded-xl border p-4">
      <p className="flex-[1_1_300px] text-sm">Analitik gagal dimuat. Data Anda aman; ini masalah koneksi atau server kami.</p>
      <Button className="h-11" onClick={() => unstable_retry()}>
        Coba lagi
      </Button>
    </div>
  );
}
