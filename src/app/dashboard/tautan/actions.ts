"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";

import { requireMerchant } from "@/lib/auth/session";
import { linksErrorKey } from "@/lib/funnel/links-errors";
import { errorText, validationText } from "@/lib/i18n-errors";
import { applyPlacement } from "@/lib/funnel/link-placement";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { saveLinksInputSchema } from "@/lib/validations/funnel";

export type SaveLinksInput = {
  links: { id?: string; label: string; url: string; isVisible: boolean }[];
  showSocialIcons: boolean;
  publicWhatsapp: boolean;
  placement: "BEFORE_SERVICES" | "AFTER_SERVICES" | "END";
};
export type SaveLinksResult = { ok: true } | { ok: false; message: string };

export async function saveMerchantLinks(input: SaveLinksInput): Promise<SaveLinksResult> {
  const { user, merchant } = await requireMerchant();
  const t = await getTranslations("links.actions");
  const parsed = saveLinksInputSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, message: issue ? validationText(await getTranslations("validation"), issue.message) : t("checkInput") };
  }

  const supabase = await createClient();
  const { data: theme, error: themeError } = await supabase
    .from("merchant_themes")
    .select("section_order")
    .eq("merchant_id", user.id)
    .maybeSingle();
  if (themeError) {
    console.error("[tautan] gagal memuat urutan bagian", themeError);
    return { ok: false, message: t("saveFailed") };
  }

  const { error } = await supabase.rpc("save_merchant_links", {
    p_links: parsed.data.links.map((l, i) => ({
      id: l.id ?? randomUUID(),
      label: l.label,
      url: l.url,
      sort_order: i,
      is_visible: l.isVisible,
    })),
    p_show_social_icons: parsed.data.showSocialIcons,
    p_public_whatsapp: parsed.data.publicWhatsapp,
    p_section_order: applyPlacement(theme?.section_order, parsed.data.placement),
  });
  if (error) {
    console.error("[tautan] gagal menyimpan", error);
    return { ok: false, message: errorText(await getTranslations("errors"), linksErrorKey(error.code), "LINKS_GENERIC") };
  }

  if (merchant.username) revalidatePath(ROUTES.merchantPage(merchant.username));
  revalidatePath(ROUTES.links);
  revalidatePath(ROUTES.appearance);
  return { ok: true };
}
