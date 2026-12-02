/**
 * Kembali ke akun utama dari akun demo: hanya keluar, lalu pemilik masuk lagi
 * lewat /masuk. Sengaja TIDAK membuat sesi apa pun (tanpa generateLink/verifyOtp).
 */
export const LEAVE_DEMO_REDIRECT = "/masuk?next=/dashboard";

export async function leaveDemo(deps: { signOut: () => Promise<unknown>; redirect: (to: string) => never }): Promise<never> {
  await deps.signOut();
  return deps.redirect(LEAVE_DEMO_REDIRECT);
}
