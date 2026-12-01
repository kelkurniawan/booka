/** Jendela bayar setelah pelanggan menekan "Bayar sekarang" pada permintaan yang disetujui. */
const PAY_WINDOW_MS = 15 * 60 * 1000;

/** min(expiresAt, sekarang + 15 menit): hanya memendekkan, tidak pernah memperpanjang. */
export function paymentHoldUntil(expiresAt: string, nowMs: number): string {
  return new Date(Math.min(Date.parse(expiresAt), nowMs + PAY_WINDOW_MS)).toISOString();
}
