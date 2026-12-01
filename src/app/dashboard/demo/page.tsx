import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { getSessionUser } from "@/lib/auth/session";
import { describe, requireDemoOwner } from "@/lib/demo/owner";
import { DEMO_SECTORS } from "@/lib/demo/sectors";
import { createAdminClient } from "@/lib/supabase/admin";

import { DemoPanel } from "./demo-panel";

export const metadata: Metadata = { title: "Akun demo" };

export default async function DemoAccountsPage() {
  const user = await getSessionUser();
  const admin = createAdminClient();
  // Selain pemilik demo, halaman ini tidak ada. Aksinya memeriksa ulang sendiri.
  const owner = user ? await requireDemoOwner({ admin, sessionUserId: async () => user.id }) : null;
  if (!owner) notFound();

  const { data, error } = await admin.from("merchants").select("demo_sector").eq("demo_role", "DEMO");
  if (error) console.error("[demo] gagal memuat daftar akun demo", { error: describe(error) });
  const created = new Set((data ?? []).map((row) => row.demo_sector));

  return (
    <>
      <PageHeader
        title="Akun demo"
        description="Satu akun contoh per jenis usaha untuk mendemokan Marky ke calon merchant."
      />
      {error ? (
        <Alert variant="destructive" className="max-w-3xl">
          <AlertTitle>Daftar akun demo gagal dimuat</AlertTitle>
          <AlertDescription>Muat ulang halaman ini sebentar lagi.</AlertDescription>
        </Alert>
      ) : (
        <DemoPanel sectors={DEMO_SECTORS.map((sector) => ({ sector, created: created.has(sector) }))} />
      )}
    </>
  );
}
