import type { PaymentEnvironment, PaymentProvider } from "@/types/database";

export const SANDBOX_BLOCKED_CODE = "BK108";
export const SANDBOX_BLOCKED_MESSAGE =
  "Kunci uji (sandbox) tidak bisa dipakai di halaman yang sudah tayang. Pakai kunci produksi dari dashboard gateway.";
export const SANDBOX_KEY_MISMATCH_MESSAGE =
  "Kunci ini adalah kunci uji (sandbox), tetapi environment yang dipilih Production. Pilih Sandbox, atau pakai kunci produksi.";

const SANDBOX_PREFIXES: Record<PaymentProvider, readonly string[]> = {
  MIDTRANS: ["SB-Mid-server-", "SB-Mid-client-"],
  XENDIT: ["xnd_development_"],
};

/** Cek prefiks kunci. Hanya pelengkap: sumber kebenaran runtime tetap kolom `environment` (DECISIONS #3). */
export function isSandboxCredential(provider: PaymentProvider, key: string): boolean {
  return SANDBOX_PREFIXES[provider].some((prefix) => key.trim().startsWith(prefix));
}

/**
 * Produksi Vercel menolak kunci uji kecuali `ALLOW_SANDBOX_PAYMENTS=true` (untuk uji sementara)
 * atau merchant-nya akun demo (`demo_role` terisi). `isDemo` bawaan false: gagal tertutup.
 */
export function paymentsLiveOnly(env: Record<string, string | undefined> = process.env, isDemo = false): boolean {
  return env.VERCEL_ENV === "production" && env.ALLOW_SANDBOX_PAYMENTS !== "true" && !isDemo;
}

/** Koneksi tersimpan yang tidak boleh menagih sekarang: environment SANDBOX saat live-only. */
export function isSandboxBlocked(environment: PaymentEnvironment, liveOnly = paymentsLiveOnly()): boolean {
  return liveOnly && environment === "SANDBOX";
}

/** Dilempar sebelum panggilan gateway apa pun. Bukan penolakan gateway: tidak menandai koneksi bermasalah. */
export class SandboxBlockedError extends Error {
  readonly code = SANDBOX_BLOCKED_CODE;
  constructor() {
    super(`${SANDBOX_BLOCKED_CODE}: ${SANDBOX_BLOCKED_MESSAGE}`);
  }
}

/** Penjaga charge: environment tersimpan, ditambah prefiks kunci terdekripsi sebagai pengaman kedua. */
export function assertChargeAllowed(
  provider: PaymentProvider,
  credential: { environment: PaymentEnvironment; credential: string },
  liveOnly = paymentsLiveOnly(),
): void {
  if (isSandboxBlocked(credential.environment, liveOnly) || (liveOnly && isSandboxCredential(provider, credential.credential))) {
    throw new SandboxBlockedError();
  }
}

/** Validasi kunci yang akan disimpan; mengembalikan pesan galat atau null bila boleh. */
export function validateKeyEnvironment(
  provider: PaymentProvider,
  key: string,
  environment: PaymentEnvironment,
  liveOnly = paymentsLiveOnly(),
): string | null {
  const sandboxKey = isSandboxCredential(provider, key);
  if (liveOnly && (environment === "SANDBOX" || sandboxKey)) return SANDBOX_BLOCKED_MESSAGE;
  if (sandboxKey && environment === "PRODUCTION") return SANDBOX_KEY_MISMATCH_MESSAGE;
  return null;
}
