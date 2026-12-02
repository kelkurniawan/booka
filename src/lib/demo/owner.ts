import "server-only";

import { randomBytes } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database } from "@/types/database";

import type { seedDemoMerchant } from "./seed";
import { DEMO_SECTOR_INFO, DEMO_SECTORS, type DemoSector } from "./sectors";

/**
 * Aksi pemilik demo (buat, siapkan ulang, masuk). Seam murni: sesi, admin client,
 * penyemai, dan verifyOtp SSR disuntikkan supaya bisa diuji tanpa Supabase.
 * Setiap aksi memeriksa pemilik lebih dulu; tanpa OWNER tidak ada panggilan admin auth.
 */
export type DemoOwnerDeps = {
  admin: SupabaseClient<Database>;
  /** Id pengguna dari `getUser()` sesi saat ini (terverifikasi server Auth), null bila tanpa sesi. */
  sessionUserId: () => Promise<string | null>;
  seed: typeof seedDemoMerchant;
  /** `verifyOtp` di klien SSR supaya cookie sesi berganti ke akun demo. */
  verifyOtp: (tokenHash: string) => Promise<{ error: unknown }>;
  /** `signOut({ scope: "others" })` di klien SSR yang sama: sesi lama akun demo dicabut. */
  signOutOthers: () => Promise<{ error: unknown }>;
};

export const DEMO_ERROR_MESSAGES = {
  BK115: "Fitur ini hanya untuk akun pemilik demo.",
  BK116: "Akun ini bukan akun demo.",
  BK117: "Gagal menyiapkan akun demo. Coba lagi.",
  invalid_sector: "Sektor demo tidak dikenal.",
  already_exists: "Akun sudah ada. Tekan Siapkan ulang bila datanya kosong.",
} as const;

export type DemoErrorCode = keyof typeof DEMO_ERROR_MESSAGES;

/** `sandboxCopied` null: tidak ada penyemaian di aksi ini, jadi tidak ada peringatan. */
export type DemoActionResult =
  | { ok: true; sandboxCopied: boolean | null }
  | { ok: false; error: DemoErrorCode; message: string };

const sectorSchema = z.enum(DEMO_SECTORS);

export const demoEmail = (sector: DemoSector) => `demo-${sector}@demo.marky.invalid`;

const fail = (error: DemoErrorCode): DemoActionResult => ({ ok: false, error, message: DEMO_ERROR_MESSAGES[error] });

/** Pesan saja ke log: objek galat Supabase bisa memuat isi permintaan. */
export const describe = (error: unknown) =>
  error instanceof Error ? error.message : (error as { message?: string; code?: string } | null)?.message ?? String(error);

function check<T extends { error: unknown }>(label: string, res: T): T {
  if (res.error) throw new Error(`${label}: ${describe(res.error)}`);
  return res;
}

/** Pemilik demo: sesi terverifikasi dan `demo_role = 'OWNER'` dibaca admin berfilter id sesi. Null = BK115. */
export async function requireDemoOwner(
  deps: Pick<DemoOwnerDeps, "admin" | "sessionUserId">,
): Promise<{ ownerId: string } | null> {
  const userId = await deps.sessionUserId();
  if (!userId) return null;
  const { data, error } = await deps.admin.from("merchants").select("demo_role").eq("id", userId).maybeSingle();
  if (error) {
    console.error("[demo] gagal membaca demo_role pemilik", { userId, error: describe(error) });
    return null;
  }
  return data?.demo_role === "OWNER" ? { ownerId: userId } : null;
}

/** Pemilik dulu, baru input: non-pemilik selalu BK115 apa pun sektornya. */
async function guard(
  deps: DemoOwnerDeps,
  input: unknown,
): Promise<{ ownerId: string; sector: DemoSector } | DemoActionResult> {
  const owner = await requireDemoOwner(deps);
  if (!owner) return fail("BK115");
  const parsed = sectorSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_sector");
  return { ownerId: owner.ownerId, sector: parsed.data };
}

async function findDemoMerchant(admin: SupabaseClient<Database>, sector: DemoSector): Promise<string | null> {
  const { data } = check(
    "cari akun demo",
    await admin.from("merchants").select("id").eq("demo_sector", sector).eq("demo_role", "DEMO").maybeSingle(),
  );
  return data?.id ?? null;
}

/** Pemilik ikut STUDIO tiap Buat dan Siapkan ulang (spec, keputusan 4). */
async function lockOwnerStudio(admin: SupabaseClient<Database>, ownerId: string) {
  check("paket pemilik", await admin.from("merchants").update({ subscription_tier: "STUDIO" }).eq("id", ownerId));
}

/**
 * Setelah disemai: kata sandi acak baru (kata sandi yang mungkin disetel dari sesi demo
 * tidak berlaku lagi), email dan username kembali ke bawaan sektor.
 */
async function restoreDemoIdentity(admin: SupabaseClient<Database>, merchantId: string, sector: DemoSector) {
  check(
    "updateUserById",
    await admin.auth.admin.updateUserById(merchantId, {
      password: randomBytes(32).toString("base64url"),
      email: demoEmail(sector),
      email_confirm: true,
    }),
  );
  check(
    "username demo",
    await admin.from("merchants").update({ username: DEMO_SECTOR_INFO[sector].username }).eq("id", merchantId),
  );
}

/**
 * Buat pengguna Auth akun demo. Bila email sudah terdaftar (ulang setelah gagal
 * sebagian), pakai pengguna itu hanya bila `app_metadata.demo_sector` cocok: kolom itu
 * hanya bisa ditulis service_role, jadi akun yang didaftarkan orang lain dengan email
 * yang sama tidak pernah diangkat menjadi akun demo.
 */
async function createOrFindDemoUser(admin: SupabaseClient<Database>, sector: DemoSector): Promise<string> {
  const email = demoEmail(sector);
  const { data, error } = await admin.auth.admin.createUser({
    email,
    // Tidak disimpan di mana pun: masuk ke akun demo hanya lewat aksi Masuk.
    password: randomBytes(32).toString("base64url"),
    email_confirm: true,
    app_metadata: { demo_sector: sector },
  });
  if (!error && data.user) return data.user.id;
  const code = (error as { code?: string } | null)?.code;
  if (code !== "email_exists" && code !== "user_already_exists") throw new Error(`createUser: ${describe(error)}`);

  const perPage = 1000;
  // shortcut: listUsers dipindai halaman demi halaman, maksimal 50 ribu pengguna; ganti ke pencarian email bila Auth menyediakannya.
  for (let page = 1; page <= 50; page++) {
    const { data: list } = check("listUsers", await admin.auth.admin.listUsers({ page, perPage }));
    const hit = list.users.find((u) => u.email === email);
    if (hit) {
      if (hit.app_metadata?.demo_sector !== sector) throw new Error("email demo dipakai pengguna yang bukan buatan panel");
      return hit.id;
    }
    if (list.users.length < perPage) break;
  }
  throw new Error("pengguna demo yang sudah ada tidak ditemukan");
}

export async function createDemoAccount(deps: DemoOwnerDeps, input: unknown): Promise<DemoActionResult> {
  const g = await guard(deps, input);
  if ("ok" in g) return g;
  const { ownerId, sector } = g;
  const { username } = DEMO_SECTOR_INFO[sector];
  const { admin } = deps;
  try {
    const { data: existing } = check(
      "cek username",
      await admin.from("merchants").select("id").eq("username", username).maybeSingle(),
    );
    // Baris ada tapi penyemaian mungkin gagal: jangan lapor sukses, arahkan ke Siapkan ulang.
    if (existing) return fail("already_exists");

    const merchantId = await createOrFindDemoUser(admin, sector);
    // Baris merchants dibuat trigger handle_new_user; isi kolom demo lewat service_role.
    const { data: row } = check(
      "kolom demo",
      await admin
        .from("merchants")
        .update({ username, demo_role: "DEMO", demo_sector: sector, onboarded_at: new Date().toISOString() })
        .eq("id", merchantId)
        .select("id")
        .maybeSingle(),
    );
    if (!row) throw new Error("baris merchants akun demo tidak ada");
    await lockOwnerStudio(admin, ownerId);
    const { sandboxCopied } = await deps.seed(admin, { merchantId, ownerId, sector });
    await restoreDemoIdentity(admin, merchantId, sector);
    return { ok: true, sandboxCopied };
  } catch (error) {
    console.error("[demo] gagal membuat akun demo", { sector, error: describe(error) });
    return fail("BK117");
  }
}

export async function resetDemoAccount(deps: DemoOwnerDeps, input: unknown): Promise<DemoActionResult> {
  const g = await guard(deps, input);
  if ("ok" in g) return g;
  const { ownerId, sector } = g;
  try {
    const merchantId = await findDemoMerchant(deps.admin, sector);
    if (!merchantId) return fail("BK116");
    await lockOwnerStudio(deps.admin, ownerId);
    const { sandboxCopied } = await deps.seed(deps.admin, { merchantId, ownerId, sector });
    await restoreDemoIdentity(deps.admin, merchantId, sector);
    return { ok: true, sandboxCopied };
  } catch (error) {
    console.error("[demo] gagal menyiapkan ulang akun demo", { sector, error: describe(error) });
    return fail("BK117");
  }
}

/**
 * Ganti sesi ke akun demo: magic link dibuat tanpa email terkirim, token_hash-nya
 * langsung diverifikasi di klien SSR. Token tidak pernah keluar dari server.
 * Pemanggil mengarahkan ke /dashboard bila ok.
 */
export async function enterDemoAccount(deps: DemoOwnerDeps, input: unknown): Promise<DemoActionResult> {
  const g = await guard(deps, input);
  if ("ok" in g) return g;
  const { sector } = g;
  const { admin } = deps;
  try {
    const merchantId = await findDemoMerchant(admin, sector);
    if (!merchantId) return fail("BK116");

    const email = demoEmail(sector);
    const { data: found } = check("getUserById", await admin.auth.admin.getUserById(merchantId));
    if (found.user?.email !== email) throw new Error("email pengguna akun demo tidak sesuai");
    // Kata sandi yang mungkin disetel sesi demo lewat auth.updateUser langsung (tidak bisa
    // dicegah di lapisan data) mati setiap pemilik masuk, sama seperti saat Siapkan ulang.
    check(
      "updateUserById",
      await admin.auth.admin.updateUserById(merchantId, { password: randomBytes(32).toString("base64url") }),
    );

    const { data: link } = check("generateLink", await admin.auth.admin.generateLink({ type: "magiclink", email }));
    if (link.user?.id !== merchantId || !link.properties?.hashed_token) throw new Error("tautan masuk bukan untuk akun demo");

    check("verifyOtp", await deps.verifyOtp(link.properties.hashed_token));
    // Sesi demo yang lebih lama (perangkat lain, tab lama) dicabut; hanya sesi baru ini yang hidup.
    // Gagal tidak membatalkan Masuk: sesi baru sudah terpasang, dan Masuk berikutnya mencoba lagi.
    const { error: signOutError } = await deps.signOutOthers();
    if (signOutError) console.error("[demo] gagal mencabut sesi demo lain", { sector, error: describe(signOutError) });
    return { ok: true, sandboxCopied: null };
  } catch (error) {
    console.error("[demo] gagal masuk ke akun demo", { sector, error: describe(error) });
    return fail("BK117");
  }
}
