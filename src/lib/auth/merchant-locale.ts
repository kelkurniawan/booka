import { isLocale, type Locale } from "@/i18n/locales";

type LocaleReader = {
  from(table: "merchants"): {
    select(cols: "locale"): {
      eq(col: "id", v: string): {
        maybeSingle(): PromiseLike<{ data: { locale: string | null } | null; error: unknown }>;
      };
    };
  };
};

/** Bahasa tersimpan merchant; null bila tanpa sesi, tanpa baris, belum memilih, atau query gagal. */
export async function readMerchantLocale(
  supabase: LocaleReader,
  userId: string | null,
): Promise<Locale | null> {
  if (!userId) return null;
  const { data, error } = await supabase.from("merchants").select("locale").eq("id", userId).maybeSingle();
  if (error) {
    console.error("[auth/merchant-locale] gagal membaca bahasa merchant", { userId, error });
    return null;
  }
  return isLocale(data?.locale) ? data.locale : null;
}
