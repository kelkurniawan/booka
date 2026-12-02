"use server";

import { resolveTxt } from "node:dns/promises";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { validationText } from "@/lib/i18n-errors";
import { vercelConfig } from "@/lib/domains/config";
import { acceptedOwnershipRecords, matchesOwnership } from "@/lib/domains/ownership";
import { isAppHost } from "@/lib/domains/routing";
import { addProjectDomain, getDomainStatus, removeProjectDomain } from "@/lib/domains/vercel";
import { serverEnv } from "@/lib/env/server";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { domainSchema } from "@/lib/validations/domain";

export type DomainActionResult = { ok: true; message?: string } | { ok: false; message: string };

async function sessionClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(ROUTES.login);
  return { supabase, userId: user.id };
}

export async function registerDomain(input: string): Promise<DomainActionResult> {
  const t = await getTranslations("domain.actions");
  const parsed = domainSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: validationText(await getTranslations("validation"), parsed.error.issues[0].message) };
  const domain = parsed.data;

  if (isAppHost(domain, serverEnv().appUrl)) {
    return { ok: false, message: t("marky") };
  }

  const config = vercelConfig();
  if (!config) return { ok: false, message: t("notConfigured") };

  const { supabase, userId } = await sessionClient();

  // Klaim baru atas domain yang sudah aktif untuk merchant lain pasti gagal
  // saat diperiksa (unique index ACTIVE); tolak di depan supaya merchant
  // tidak menunggu DNS untuk sesuatu yang mustahil.
  const { count: activeElsewhere } = await createAdminClient()
    .from("merchant_domains")
    .select("merchant_id", { count: "exact", head: true })
    .eq("domain", domain)
    .eq("status", "ACTIVE")
    .neq("merchant_id", userId);
  if ((activeElsewhere ?? 0) > 0) {
    return { ok: false, message: t("usedElsewhere") };
  }

  const { error } = await supabase.from("merchant_domains").insert({ merchant_id: userId, domain });
  if (error) {
    if (error.code === "23505") return { ok: false, message: t("releaseFirst") };
    if (error.code === "BK010") return { ok: false, message: t("studioOnly") };
    console.error("[domain] gagal mendaftarkan domain", { userId, error });
    return { ok: false, message: t("registerFailed") };
  }

  const added = await addProjectDomain(config, domain);
  if (!added.ok) {
    // Baris tanpa domain di Vercel hanya membingungkan; batalkan.
    await supabase.from("merchant_domains").delete().eq("merchant_id", userId);
    console.error("[domain] Vercel menolak domain", { userId, domain, reason: added.message });
    return { ok: false, message: t("vercelRejected") };
  }

  revalidatePath(ROUTES.domain);
  return { ok: true };
}

/** Apakah TXT `_marky.<domain>` (atau `_booka.` lama) memuat token merchant ini. */
async function ownsDomain(domain: string, token: string): Promise<boolean> {
  const found: Record<string, string[][]> = {};
  const names = acceptedOwnershipRecords(domain, token).map((r) => r.name);
  const results = await Promise.allSettled(names.map((n) => resolveTxt(n)));
  results.forEach((r, i) => {
    // Rejected (ENOTFOUND/ENODATA): record belum ada atau belum menyebar.
    if (r.status === "fulfilled") found[names[i]] = r.value;
  });
  return matchesOwnership(found, domain, token);
}

export async function checkDomain(): Promise<DomainActionResult> {
  const t = await getTranslations("domain.actions");
  const config = vercelConfig();
  if (!config) return { ok: false, message: t("notConfigured") };

  const { supabase, userId } = await sessionClient();
  const { data: row } = await supabase
    .from("merchant_domains")
    .select("domain, status, verification_token")
    .eq("merchant_id", userId)
    .maybeSingle();
  if (!row) return { ok: false, message: t("noDomain") };
  if (row.status === "ACTIVE") return { ok: true, message: t("alreadyActive") };

  const [owned, status] = await Promise.all([
    ownsDomain(row.domain, row.verification_token),
    getDomainStatus(config, row.domain),
  ]);

  if (!owned) {
    return { ok: false, message: t("txtMissing") };
  }
  if (!status.ok) {
    console.error("[domain] gagal memeriksa status di Vercel", { userId, reason: status.message });
    return { ok: false, message: t("statusFailed") };
  }
  if (status.value.misconfigured) {
    return { ok: false, message: t("misconfigured") };
  }
  if (!status.value.verified) {
    return { ok: false, message: t("verifying") };
  }

  // Status hanya boleh ditulis service role (lihat migration). Filter
  // merchant_id + domain eksplisit karena klien admin tidak punya RLS.
  const { error } = await createAdminClient()
    .from("merchant_domains")
    .update({ status: "ACTIVE", verified_at: new Date().toISOString() })
    .eq("merchant_id", userId)
    .eq("domain", row.domain);
  if (error) {
    if (error.code === "23505") return { ok: false, message: t("activeElsewhere") };
    console.error("[domain] gagal mengaktifkan domain", { userId, error });
    return { ok: false, message: t("activateFailed") };
  }

  revalidatePath(ROUTES.domain);
  return { ok: true, message: t("activated") };
}

export async function removeDomain(): Promise<DomainActionResult> {
  const t = await getTranslations("domain.actions");
  const { supabase, userId } = await sessionClient();
  const { data: row } = await supabase
    .from("merchant_domains")
    .select("domain")
    .eq("merchant_id", userId)
    .maybeSingle();
  if (!row) return { ok: true };

  const { error } = await supabase.from("merchant_domains").delete().eq("merchant_id", userId);
  if (error) {
    console.error("[domain] gagal melepas domain", { userId, error });
    return { ok: false, message: t("releaseFailed") };
  }

  // Lepas dari proyek Vercel hanya bila tidak ada merchant lain yang masih
  // mengklaim nama yang sama -- klaim mereka butuh domain tetap terpasang.
  const config = vercelConfig();
  if (config) {
    const { count } = await createAdminClient()
      .from("merchant_domains")
      .select("merchant_id", { count: "exact", head: true })
      .eq("domain", row.domain);
    if ((count ?? 0) === 0) {
      const removed = await removeProjectDomain(config, row.domain);
      if (!removed.ok) console.error("[domain] gagal melepas dari Vercel", { domain: row.domain, reason: removed.message });
    }
  }

  revalidatePath(ROUTES.domain);
  return { ok: true };
}
