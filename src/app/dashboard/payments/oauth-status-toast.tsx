"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";

// Nilai query `oauth_error` -> kunci katalog `payments.oauth.*`.
const OAUTH_ERROR_KEYS = {
  not_configured: "notConfigured",
  denied: "denied",
  invalid_state: "invalidState",
  token_exchange_failed: "tokenExchangeFailed",
  save_failed: "saveFailed",
} as const;

const PROVIDER_LABELS: Record<string, string> = {
  MIDTRANS: "Midtrans",
  XENDIT: "Xendit",
};

/**
 * Menampilkan toast hasil redirect dari /api/payments/[provider]/{connect,callback}
 * lalu membersihkan query string-nya, supaya refresh halaman tidak
 * menampilkan toast yang sama berulang-ulang.
 */
export function OAuthStatusToast({
  connected,
  oauthError,
  provider,
}: {
  connected?: string;
  oauthError?: string;
  provider?: string;
}) {
  const t = useTranslations("payments.oauth");
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (connected) {
      toast.success(t("connected", { provider: PROVIDER_LABELS[connected] ?? connected }));
      router.replace(pathname);
    } else if (oauthError) {
      const key = OAUTH_ERROR_KEYS[oauthError as keyof typeof OAUTH_ERROR_KEYS];
      const message = key ? t(key) : t("generic");
      toast.error(provider ? t("withProvider", { provider: PROVIDER_LABELS[provider] ?? provider, message }) : message);
      router.replace(pathname);
    }
    // Sengaja hanya jalan sekali saat query param dari redirect awal muncul.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
