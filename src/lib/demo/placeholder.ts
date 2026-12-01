/**
 * Kontak contoh di booking akun demo. Nomor `0812000NNNN` bisa saja milik orang
 * sungguhan, dan akun demo berpaket STUDIO dengan pengingat aktif, jadi dispatch
 * notifikasi tidak pernah mengirim ke kontak ini (modul murni, tanpa server-only).
 */

/** Awalan nomor pelanggan contoh setelah `normalizeWhatsapp` (`0812000` jadi `+62812000`). */
export const DEMO_CUSTOMER_PHONE_PREFIX = "+62812000";

/** Nomor lokal pelanggan contoh ke-n untuk preset: `0812000` + 4 digit. */
export const demoCustomerPhone = (n: number) => `0812000${String(n).padStart(4, "0")}`;

/** Domain `.invalid` (RFC 2606) tidak pernah bisa menerima surat; email akun demo memakainya. */
export const isUndeliverableEmail = (email: string | null | undefined): boolean =>
  Boolean(email && email.trim().toLowerCase().endsWith(".invalid"));

/**
 * Alasan melewati satu pengiriman, atau null bila boleh dikirim. Nomor contoh hanya
 * dilewati untuk merchant DEMO: merchant biasa bisa punya pelanggan sungguhan
 * berawalan sama. Email `.invalid` selalu dilewati.
 */
export function placeholderSkip(
  demoRole: string | null | undefined,
  to: { whatsapp?: string | null; email?: string | null },
): { skipped: string } | null {
  if (demoRole === "DEMO" && to.whatsapp?.startsWith(DEMO_CUSTOMER_PHONE_PREFIX)) {
    return { skipped: "Kontak contoh akun demo" };
  }
  if (isUndeliverableEmail(to.email)) return { skipped: "Email tidak bisa menerima surat (.invalid)" };
  return null;
}
