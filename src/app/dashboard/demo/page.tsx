import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { getSessionUser } from "@/lib/auth/session";
import { describe, requireDemoOwner } from "@/lib/demo/owner";
import { DEMO_SECTORS } from "@/lib/demo/sectors";
import { createAdminClient } from "@/lib/supabase/admin";

import { DemoPanel } from "./demo-panel";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("demo.page"))("title") };
}

export default async function DemoAccountsPage() {
  const t = await getTranslations("demo.page");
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
        title={t("title")}
        description={t("description")}
      />
      {error ? (
        <Alert variant="destructive" className="max-w-3xl">
          <AlertTitle>{t("loadFailedTitle")}</AlertTitle>
          <AlertDescription>{t("loadFailedBody")}</AlertDescription>
        </Alert>
      ) : (
        <DemoPanel sectors={DEMO_SECTORS.map((sector) => ({ sector, created: created.has(sector) }))} />
      )}
    </>
  );
}
