import { createHash } from "node:crypto";

/**
 * Apakah password ini pernah bocor, menurut Pwned Passwords. Pengganti "leaked password
 * protection" Supabase yang hanya ada di paket Pro.
 *
 * Yang dikirim hanya 5 karakter pertama hash SHA-1 (k-anonymity): password, hash lengkap,
 * dan email tidak pernah keluar dari server. Gagal terbuka: layanan mati atau lambat tidak
 * boleh menghalangi orang mendaftar.
 */
export async function isLeakedPassword(password: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const hash = createHash("sha1").update(password).digest("hex").toUpperCase();
  try {
    const response = await fetcher(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(2000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    // Baris "SUFFIX:JUMLAH"; baris pengisi (padding) berjumlah 0.
    return (await response.text()).split(/\r?\n/).some((line) => {
      const [suffix, count] = line.split(":");
      return suffix === hash.slice(5) && Number(count) > 0;
    });
  } catch (error) {
    console.warn("[auth] cek password bocor dilewati", { error });
    return false;
  }
}
