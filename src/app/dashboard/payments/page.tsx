import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/layout/page-header";
import { getSessionUser } from "@/lib/auth/session";
import { serverEnv } from "@/lib/env/server";
import { loadMerchantCredential } from "@/lib/payments/credentials";
import { paymentsLiveOnly } from "@/lib/payments/environment";
import { getOAuthConfig, isOAuthConfigured } from "@/lib/payments/oauth-config";
import { selectActiveConnection } from "@/lib/payments/select-connection";
import { paymentWebhookUrl } from "@/lib/payments/webhook-url";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { maskCredential } from "@/lib/validations/payment-connection";
import type { PaymentConnection, PaymentProvider } from "@/types/database";

import { OAuthStatusToast } from "./oauth-status-toast";
import { PaymentMethodsCard } from "./payment-methods-card";
import { ProviderCard } from "./provider-card";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("payments.page"))("title") };
}

const PROVIDERS: PaymentProvider[] = ["MIDTRANS", "XENDIT"];

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; oauth_error?: string; provider?: string }>;
}) {
  // getSessionUser() dibungkus cache() -- dashboard/layout.tsx sudah
  // memanggil requireMerchant() (yang memanggil getSessionUser() di
  // dalamnya) di render pass yang sama, jadi baris ini TIDAK menambah
  // round-trip auth baru. Halaman ini tidak butuh field SessionMerchant
  // (cuma active_payment_provider, yang tidak ada di sana), jadi
  // getSessionUser() saja cukup -- query merchants di bawah tetap perlu
  // jalan sendiri untuk kolom itu.
  const [user, t] = await Promise.all([getSessionUser(), getTranslations("payments.page")]);
  if (!user) {
    redirect(ROUTES.login);
  }
  const supabase = await createClient();

  const { connected, oauth_error: oauthError, provider: errorProvider } = await searchParams;

  const [{ data: connectionRows }, { data: merchantRow }] = await Promise.all([
    supabase.from("payment_connections").select("*").eq("merchant_id", user.id),
    supabase.from("merchants").select("active_payment_provider, demo_role").eq("id", user.id).maybeSingle(),
  ]);

  const connectionByProvider = new Map<PaymentProvider, PaymentConnection>(
    (connectionRows ?? []).map((row) => [row.provider, row]),
  );

  // Provider yang benar-benar dipakai POST /api/bookings untuk booking baru
  // -- aturan yang SAMA PERSIS dengan route itu (selectActiveConnection),
  // supaya badge di bawah tidak bisa diam-diam tidak sinkron dengan
  // perilaku booking sungguhan. Badge hanya ditampilkan kalau merchant
  // punya LEBIH DARI SATU koneksi ACTIVE -- kalau cuma satu, tidak ada
  // ambiguitas untuk dijelaskan.
  const activeConnections = (connectionRows ?? [])
    .filter((row) => row.status === "ACTIVE")
    .sort((a, b) => a.connected_at.localeCompare(b.connected_at));
  const usedForBookingProvider: PaymentProvider | null =
    activeConnections.length > 1
      ? (selectActiveConnection(activeConnections, merchantRow?.active_payment_provider ?? null)
          ?.provider ?? null)
      : null;

  // Server Key/token TIDAK PERNAH dikirim penuh ke browser — didekripsi di
  // sini hanya untuk dipotong jadi 4 karakter terakhir sebelum dirender.
  const cards = await Promise.all(
    PROVIDERS.map(async (provider) => {
      const connection = connectionByProvider.get(provider) ?? null;
      let maskedCredential: string | null = null;

      if (connection?.status === "ACTIVE") {
        const credential = await loadMerchantCredential(user.id, provider);
        if (credential) maskedCredential = maskCredential(credential.credential);
      }

      return {
        provider,
        connection,
        maskedCredential,
        isUsedForBooking: usedForBookingProvider === provider,
      };
    }),
  );

  const liveOnly = paymentsLiveOnly(process.env, merchantRow?.demo_role != null);

  // Provider yang dipakai booking baru (aturan sama dengan POST /api/bookings),
  // tidak hanya saat ada dua koneksi ACTIVE.
  const gatewayProvider =
    selectActiveConnection(activeConnections, merchantRow?.active_payment_provider ?? null)
      ?.provider ?? null;
  const { data: settings } = await supabase
    .from("merchant_settings")
    .select("payment_methods, default_payment_method, unavailable_methods")
    .eq("merchant_id", user.id)
    .maybeSingle();
  // payment_method_limits hanya terbaca service_role; hanya kolom batas yang diambil.
  const { data: limitRows } = gatewayProvider
    ? await createAdminClient()
        .from("payment_method_limits")
        .select("provider, method, min_amount, max_amount")
        .eq("provider", gatewayProvider)
    : { data: [] };

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <OAuthStatusToast connected={connected} oauthError={oauthError} provider={errorProvider} />

      <div className="mb-4 grid gap-4 md:grid-cols-2" id="payment-providers" data-tour="payment-providers">
        {cards.map(({ provider, connection, maskedCredential, isUsedForBooking }) => (
          <ProviderCard
            key={provider}
            provider={provider}
            connection={connection}
            maskedCredential={maskedCredential}
            isUsedForBooking={isUsedForBooking}
            liveOnly={liveOnly}
            oauthAvailable={isOAuthConfigured(getOAuthConfig(provider))}
            webhookUrl={paymentWebhookUrl(serverEnv().appUrl, provider)}
          />
        ))}
      </div>

      <PaymentMethodsCard
        provider={gatewayProvider}
        initialMethods={settings?.payment_methods ?? ["qris"]}
        initialDefault={settings?.default_payment_method ?? null}
        unavailable={settings?.unavailable_methods ?? []}
        limits={(limitRows ?? []).map(({ method, min_amount, max_amount }) => ({
          method,
          min_amount,
          max_amount,
        }))}
      />
    </>
  );
}
