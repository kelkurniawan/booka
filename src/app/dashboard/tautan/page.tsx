import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/layout/page-header";
import { requireMerchant } from "@/lib/auth/session";
import { placementFromOrder } from "@/lib/funnel/link-placement";
import { createClient } from "@/lib/supabase/server";
import { resolveTheme } from "@/lib/theme/resolve";

import { LinksEditor } from "./links-editor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("links.meta");
  return { title: t("title") };
}

export default async function LinksPage() {
  const { user, merchant } = await requireMerchant();
  const t = await getTranslations("links");
  const supabase = await createClient();

  const [themeResult, linksResult, profilResult, contactsResult] = await Promise.all([
    supabase.from("merchant_themes").select("*").eq("merchant_id", user.id).maybeSingle(),
    supabase
      .from("merchant_links")
      .select("id, label, url, is_visible")
      .eq("merchant_id", user.id)
      .order("sort_order", { ascending: true }),
    supabase.from("merchants").select("bio").eq("id", user.id).maybeSingle(),
    supabase.rpc("get_public_contacts", { p_merchant_id: user.id }),
  ]);

  const failure = themeResult.error ?? linksResult.error;
  if (failure) {
    console.error("[tautan] gagal memuat", { userId: user.id, error: failure });
    return (
      <p role="alert" className="text-muted-foreground text-sm">
        {t("loadError")}
      </p>
    );
  }

  const theme = themeResult.data ?? null;
  return (
    <>
      <PageHeader
        title={t("header.title")}
        description={t("header.description")}
      />
      <div data-tour="links-editor">
      <LinksEditor
        initialLinks={(linksResult.data ?? []).map((l) => ({ id: l.id, label: l.label, url: l.url, isVisible: l.is_visible }))}
        initialShowSocial={theme?.show_social_icons ?? true}
        initialPublicWhatsapp={theme?.public_whatsapp ?? false}
        hiddenLinks={theme?.hidden_sections?.includes("LINKS") ?? false}
        initialPlacement={placementFromOrder(theme?.section_order)}
        theme={resolveTheme(merchant.subscription_tier, theme)}
        name={merchant.full_name ?? merchant.username ?? ""}
        bio={profilResult.data?.bio ?? null}
        avatarUrl={merchant.avatar_url}
        contacts={contactsResult.data?.[0] ?? null}
      />
      </div>
    </>
  );
}
