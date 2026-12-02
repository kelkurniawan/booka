import assert from "node:assert/strict";
import { test } from "node:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

import { createDemoAccount, enterDemoAccount, requireDemoOwner, resetDemoAccount, type DemoOwnerDeps } from "./owner";

type Query = { table: string; op: "select" | "update"; values?: Record<string, unknown>; filters: Record<string, unknown> };
type Res = { data: unknown; error?: unknown };

const OWNER = "owner-1";
const DEMO = "demo-1";

/**
 * Admin palsu: setiap query `from()` diteruskan ke `answer` beserta filter `eq`-nya,
 * dan setiap panggilan `auth.admin.*` dicatat.
 */
function fakeDeps(opts: {
  sessionUserId?: string | null;
  ownerRole?: string | null;
  answer?: (q: Query) => Res | undefined;
  auth?: Partial<Record<"createUser" | "listUsers" | "getUserById" | "generateLink" | "updateUserById", (arg: unknown) => Res>>;
  seed?: DemoOwnerDeps["seed"];
  verifyOtp?: DemoOwnerDeps["verifyOtp"];
  signOutOthers?: DemoOwnerDeps["signOutOthers"];
}) {
  const queries: Query[] = [];
  const authCalls: { name: string; arg: unknown }[] = [];
  const seedCalls: unknown[] = [];
  const otpCalls: string[] = [];
  /** Urutan panggilan auth, penyemai, verifyOtp, dan signOutOthers. */
  const order: string[] = [];

  const respond = (q: Query): Res => {
    if (q.table === "merchants" && q.op === "select" && q.filters.id === OWNER) {
      return { data: { demo_role: opts.ownerRole === undefined ? "OWNER" : opts.ownerRole } };
    }
    return opts.answer?.(q) ?? { data: null };
  };

  const from = (table: string) => {
    const q: Query = { table, op: "select", filters: {} };
    const chain: Record<string, unknown> = {};
    const done = () => {
      queries.push(q);
      const r = respond(q);
      return { data: r.data ?? null, error: r.error ?? null };
    };
    chain.select = () => chain;
    chain.update = (values: Record<string, unknown>) => {
      q.op = "update";
      q.values = values;
      return chain;
    };
    chain.eq = (col: string, val: unknown) => {
      q.filters[col] = val;
      return chain;
    };
    chain.maybeSingle = () => Promise.resolve(done());
    chain.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(done()).then(ok, bad);
    return chain;
  };

  const authFn = (name: keyof NonNullable<typeof opts.auth>) => (arg: unknown) => {
    authCalls.push({ name, arg });
    order.push(name);
    const fallback = name === "updateUserById" ? { data: { user: {} } } : { data: null, error: { message: `${name} tidak disiapkan` } };
    const r = opts.auth?.[name]?.(arg) ?? fallback;
    return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
  };

  const admin = {
    from,
    auth: {
      admin: {
        createUser: authFn("createUser"),
        listUsers: authFn("listUsers"),
        getUserById: (id: string) => authFn("getUserById")(id),
        generateLink: authFn("generateLink"),
        updateUserById: (id: string, attrs: object) => authFn("updateUserById")({ id, ...attrs }),
      },
    },
  } as unknown as SupabaseClient<Database>;

  const deps: DemoOwnerDeps = {
    admin,
    sessionUserId: async () => (opts.sessionUserId === undefined ? OWNER : opts.sessionUserId),
    seed:
      opts.seed ??
      (async (_admin, input) => {
        seedCalls.push(input);
        order.push("seed");
        return { sandboxCopied: true };
      }),
    verifyOtp:
      opts.verifyOtp ??
      (async (tokenHash) => {
        otpCalls.push(tokenHash);
        order.push("verifyOtp");
        return { error: null };
      }),
    signOutOthers:
      opts.signOutOthers ??
      (async () => {
        order.push("signOutOthers");
        return { error: null };
      }),
  };
  return { deps, queries, authCalls, seedCalls, otpCalls, order };
}

const quiet = (t: { mock: { method: (o: object, k: string, f: () => void) => unknown } }) =>
  t.mock.method(console, "error", () => {});

test("requireDemoOwner: OWNER dibaca lewat admin berfilter id sesi", async () => {
  const f = fakeDeps({});
  assert.deepEqual(await requireDemoOwner(f.deps), { ownerId: OWNER });
  assert.deepEqual(f.queries[0], { table: "merchants", op: "select", filters: { id: OWNER } });
});

test("requireDemoOwner: tanpa sesi, DEMO, atau null ditolak", async () => {
  assert.equal(await requireDemoOwner(fakeDeps({ sessionUserId: null }).deps), null);
  assert.equal(await requireDemoOwner(fakeDeps({ ownerRole: "DEMO" }).deps), null);
  assert.equal(await requireDemoOwner(fakeDeps({ ownerRole: null }).deps), null);
});

test("bukan OWNER: BK115 di semua aksi tanpa panggilan admin auth atau penyemai", async () => {
  for (const role of [null, "DEMO"]) {
    const f = fakeDeps({ ownerRole: role });
    for (const action of [createDemoAccount, resetDemoAccount, enterDemoAccount]) {
      const r = await action(f.deps, "salon");
      assert.deepEqual(r, { ok: false, error: "BK115", message: "Fitur ini hanya untuk akun pemilik demo." });
    }
    assert.equal(f.authCalls.length, 0);
    assert.equal(f.seedCalls.length, 0);
    assert.equal(f.otpCalls.length, 0);
    // Hanya satu query per aksi: cek peran pemilik.
    assert.ok(f.queries.every((q) => q.filters.id === OWNER && q.op === "select"));
  }
});

test("sektor asing: galat validasi tanpa panggilan admin auth", async () => {
  const f = fakeDeps({});
  for (const action of [createDemoAccount, resetDemoAccount, enterDemoAccount]) {
    for (const bad of ["spa", "", null, 1, "Salon"]) {
      const r = await action(f.deps, bad);
      assert.equal(r.ok, false);
      assert.equal(!r.ok && r.error, "invalid_sector");
    }
  }
  assert.equal(f.authCalls.length, 0);
  assert.equal(f.seedCalls.length, 0);
});

test("createDemoAccount: email demo, kata sandi acak, kolom demo ditulis berfilter id baru, lalu disemai", async () => {
  const f = fakeDeps({
    answer: (q) => (q.op === "update" && q.filters.id === DEMO ? { data: { id: DEMO } } : undefined),
    auth: { createUser: () => ({ data: { user: { id: DEMO } } }) },
  });
  const r = await createDemoAccount(f.deps, "salon");
  assert.deepEqual(r, { ok: true, sandboxCopied: true });

  const create = f.authCalls.find((c) => c.name === "createUser")?.arg as Record<string, unknown>;
  assert.equal(create.email, "demo-salon@demo.marky.invalid");
  assert.equal(create.email_confirm, true);
  assert.match(String(create.password), /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(create.app_metadata, { demo_sector: "salon" });

  const lookup = f.queries.find((q) => q.filters.username === "demo-salon");
  assert.ok(lookup, "cek username lebih dulu");
  const demoUpdate = f.queries.find((q) => q.op === "update" && q.filters.id === DEMO);
  assert.equal(demoUpdate?.values?.username, "demo-salon");
  assert.equal(demoUpdate?.values?.demo_role, "DEMO");
  assert.equal(demoUpdate?.values?.demo_sector, "salon");
  assert.equal(typeof demoUpdate?.values?.onboarded_at, "string");
  const ownerUpdate = f.queries.find((q) => q.op === "update" && q.filters.id === OWNER);
  assert.deepEqual(ownerUpdate?.values, { subscription_tier: "STUDIO" });
  // Setiap update berfilter id.
  assert.ok(f.queries.filter((q) => q.op === "update").every((q) => Object.keys(q.filters).join() === "id"));
  assert.deepEqual(f.seedCalls, [{ merchantId: DEMO, ownerId: OWNER, sector: "salon" }]);
});

test("createDemoAccount: dua kali dibuat menghasilkan kata sandi berbeda", async () => {
  const passwords: unknown[] = [];
  for (let i = 0; i < 2; i++) {
    const f = fakeDeps({
      answer: (q) => (q.op === "update" ? { data: { id: DEMO } } : undefined),
      auth: { createUser: () => ({ data: { user: { id: DEMO } } }) },
    });
    await createDemoAccount(f.deps, "salon");
    passwords.push((f.authCalls[0].arg as { password: string }).password);
  }
  assert.notEqual(passwords[0], passwords[1]);
});

test("createDemoAccount: username sudah ada, kembalikan already_exists tanpa createUser", async () => {
  const f = fakeDeps({
    answer: (q) => (q.filters.username === "demo-kelas" ? { data: { id: DEMO } } : undefined),
  });
  const res = await createDemoAccount(f.deps, "kelas");
  assert.equal(res.ok, false);
  assert.equal(!res.ok && res.error, "already_exists");
  assert.equal(f.authCalls.length, 0);
  assert.equal(f.seedCalls.length, 0);
});

test("createDemoAccount: pengguna sudah ada (ulang setelah gagal sebagian) dicari lewat email lalu dilanjutkan", async () => {
  const f = fakeDeps({
    answer: (q) => (q.op === "update" ? { data: { id: DEMO } } : undefined),
    auth: {
      createUser: () => ({ data: { user: null }, error: { code: "email_exists", status: 422, message: "exists" } }),
      listUsers: () => ({
        data: {
          users: [
            { id: "lain", email: "orang@contoh.id", app_metadata: {} },
            { id: DEMO, email: "demo-salon@demo.marky.invalid", app_metadata: { demo_sector: "salon" } },
          ],
        },
      }),
    },
  });
  assert.deepEqual(await createDemoAccount(f.deps, "salon"), { ok: true, sandboxCopied: true });
  assert.deepEqual(f.seedCalls, [{ merchantId: DEMO, ownerId: OWNER, sector: "salon" }]);
});

test("createDemoAccount: email demo milik akun yang bukan buatan panel ditolak BK117", async (t) => {
  quiet(t);
  const f = fakeDeps({
    answer: (q) => (q.op === "update" ? { data: { id: "penyusup" } } : undefined),
    auth: {
      createUser: () => ({ data: { user: null }, error: { code: "email_exists", status: 422, message: "exists" } }),
      listUsers: () => ({ data: { users: [{ id: "penyusup", email: "demo-salon@demo.marky.invalid", app_metadata: {} }] } }),
    },
  });
  const r = await createDemoAccount(f.deps, "salon");
  assert.equal(!r.ok && r.error, "BK117");
  assert.ok(!f.queries.some((q) => q.op === "update"), "tidak ada yang ditulis");
  assert.equal(f.seedCalls.length, 0);
});

test("createDemoAccount: createUser gagal → BK117 tanpa teks mentah", async (t) => {
  quiet(t);
  const f = fakeDeps({
    auth: { createUser: () => ({ data: { user: null }, error: { code: "email_address_invalid", message: "Email address is invalid" } }) },
  });
  const r = await createDemoAccount(f.deps, "salon");
  assert.deepEqual(r, { ok: false, error: "BK117", message: "Gagal menyiapkan akun demo. Coba lagi." });
  assert.equal(f.seedCalls.length, 0);
});

test("createDemoAccount: baris merchant tidak ter-update atau penyemai gagal → BK117", async (t) => {
  quiet(t);
  const noRow = fakeDeps({ auth: { createUser: () => ({ data: { user: { id: DEMO } } }) } });
  assert.equal((await createDemoAccount(noRow.deps, "salon")).ok, false);
  assert.equal(noRow.seedCalls.length, 0);

  const seedFails = fakeDeps({
    answer: (q) => (q.op === "update" ? { data: { id: DEMO } } : undefined),
    auth: { createUser: () => ({ data: { user: { id: DEMO } } }) },
    seed: async () => {
      throw new Error("Penyemai demo gagal di services: duplicate key");
    },
  });
  const r = await createDemoAccount(seedFails.deps, "salon");
  assert.deepEqual(r, { ok: false, error: "BK117", message: "Gagal menyiapkan akun demo. Coba lagi." });
});

const demoTarget = (sector: string) => (q: Query) =>
  q.table === "merchants" && q.op === "select" && q.filters.demo_sector === sector && q.filters.demo_role === "DEMO"
    ? { data: { id: DEMO } }
    : undefined;

test("resetDemoAccount: target dicari berfilter sektor dan DEMO, lalu disemai ulang", async () => {
  const f = fakeDeps({ answer: demoTarget("restoran") });
  assert.deepEqual(await resetDemoAccount(f.deps, "restoran"), { ok: true, sandboxCopied: true });
  assert.deepEqual(f.seedCalls, [{ merchantId: DEMO, ownerId: OWNER, sector: "restoran" }]);
  assert.deepEqual(f.authCalls.map((c) => c.name), ["updateUserById"]);
});

test("resetDemoAccount: belum dibuat → BK116; penyemai gagal → BK117", async (t) => {
  quiet(t);
  const none = fakeDeps({});
  const missing = await resetDemoAccount(none.deps, "salon");
  assert.equal(!missing.ok && missing.error, "BK116");
  assert.equal(none.seedCalls.length, 0);

  const fails = fakeDeps({
    answer: demoTarget("salon"),
    seed: async () => {
      throw new Error("boom");
    },
  });
  const r = await resetDemoAccount(fails.deps, "salon");
  assert.equal(!r.ok && r.error, "BK117");
});

test("enterDemoAccount: target bukan DEMO → BK116 tanpa generateLink atau verifyOtp", async () => {
  const f = fakeDeps({ answer: () => ({ data: null }) });
  const r = await enterDemoAccount(f.deps, "salon");
  assert.deepEqual(r, { ok: false, error: "BK116", message: "Akun ini bukan akun demo." });
  assert.equal(f.authCalls.length, 0);
  assert.equal(f.otpCalls.length, 0);
});

test("enterDemoAccount: verifyOtp menerima token_hash dari generateLink untuk email akun demo", async () => {
  const f = fakeDeps({
    answer: demoTarget("salon"),
    auth: {
      getUserById: () => ({ data: { user: { id: DEMO, email: "demo-salon@demo.marky.invalid" } } }),
      generateLink: () => ({ data: { user: { id: DEMO }, properties: { hashed_token: "hash-abc" } } }),
    },
  });
  assert.deepEqual(await enterDemoAccount(f.deps, "salon"), { ok: true, sandboxCopied: null });
  assert.deepEqual(f.authCalls.map((c) => c.name), ["getUserById", "updateUserById", "generateLink"]);
  assert.equal(f.authCalls[0].arg, DEMO);
  assert.deepEqual(f.authCalls[2].arg, { type: "magiclink", email: "demo-salon@demo.marky.invalid" });
  assert.deepEqual(f.otpCalls, ["hash-abc"]);
});

test("enterDemoAccount: email tak terduga, tautan untuk pengguna lain, atau verifyOtp gagal → BK117", async (t) => {
  quiet(t);
  const wrongEmail = fakeDeps({
    answer: demoTarget("salon"),
    auth: { getUserById: () => ({ data: { user: { id: DEMO, email: "pemilik@contoh.id" } } }) },
  });
  assert.equal((await enterDemoAccount(wrongEmail.deps, "salon")).ok, false);
  assert.ok(!wrongEmail.authCalls.some((c) => c.name === "generateLink"));
  assert.equal(wrongEmail.otpCalls.length, 0);

  const otherUser = fakeDeps({
    answer: demoTarget("salon"),
    auth: {
      getUserById: () => ({ data: { user: { id: DEMO, email: "demo-salon@demo.marky.invalid" } } }),
      generateLink: () => ({ data: { user: { id: "lain" }, properties: { hashed_token: "hash-x" } } }),
    },
  });
  assert.equal((await enterDemoAccount(otherUser.deps, "salon")).ok, false);
  assert.equal(otherUser.otpCalls.length, 0);

  const otpFails = fakeDeps({
    answer: demoTarget("salon"),
    auth: {
      getUserById: () => ({ data: { user: { id: DEMO, email: "demo-salon@demo.marky.invalid" } } }),
      generateLink: () => ({ data: { user: { id: DEMO }, properties: { hashed_token: "hash-abc" } } }),
    },
    verifyOtp: async () => ({ error: { message: "Token has expired or is invalid" } }),
  });
  const r = await enterDemoAccount(otpFails.deps, "salon");
  assert.deepEqual(r, { ok: false, error: "BK117", message: "Gagal menyiapkan akun demo. Coba lagi." });
});

test("createDemoAccount dan resetDemoAccount: setelah disemai, kata sandi acak baru, email dan username dikembalikan", async () => {
  const create = fakeDeps({
    answer: (q) => (q.op === "update" && q.filters.id === DEMO ? { data: { id: DEMO } } : undefined),
    auth: { createUser: () => ({ data: { user: { id: DEMO } } }) },
  });
  const reset = fakeDeps({ answer: demoTarget("salon") });
  assert.equal((await createDemoAccount(create.deps, "salon")).ok, true);
  assert.equal((await resetDemoAccount(reset.deps, "salon")).ok, true);
  const passwords: string[] = [];
  for (const f of [create, reset]) {
    assert.ok(f.order.indexOf("seed") < f.order.indexOf("updateUserById"), "identitas dipulihkan setelah penyemaian");
    const call = f.authCalls.find((c) => c.name === "updateUserById")!.arg as Record<string, unknown>;
    assert.equal(call.id, DEMO);
    assert.equal(call.email, "demo-salon@demo.marky.invalid");
    assert.equal(call.email_confirm, true);
    assert.match(String(call.password), /^[A-Za-z0-9_-]{43}$/);
    passwords.push(String(call.password));
    const username = f.queries.filter((q) => q.op === "update" && q.filters.id === DEMO).at(-1);
    assert.deepEqual(username?.values, { username: "demo-salon" });
  }
  assert.notEqual(passwords[0], passwords[1]);
});

test("resetDemoAccount: updateUserById gagal → BK117", async (t) => {
  quiet(t);
  const f = fakeDeps({
    answer: demoTarget("salon"),
    auth: { updateUserById: () => ({ data: null, error: { message: "User not found" } }) },
  });
  const r = await resetDemoAccount(f.deps, "salon");
  assert.deepEqual(r, { ok: false, error: "BK117", message: "Gagal menyiapkan akun demo. Coba lagi." });
});

const enterAuth = {
  getUserById: () => ({ data: { user: { id: DEMO, email: "demo-salon@demo.marky.invalid" } } }),
  generateLink: () => ({ data: { user: { id: DEMO }, properties: { hashed_token: "hash-abc" } } }),
};

test("enterDemoAccount: sesi demo lain dicabut setelah verifyOtp", async () => {
  const f = fakeDeps({ answer: demoTarget("salon"), auth: enterAuth });
  assert.deepEqual(await enterDemoAccount(f.deps, "salon"), { ok: true, sandboxCopied: null });
  assert.deepEqual(f.order.slice(-2), ["verifyOtp", "signOutOthers"]);
});

test("enterDemoAccount: verifyOtp gagal → tanpa signOutOthers; signOutOthers gagal tetap masuk", async (t) => {
  quiet(t);
  const otpFails = fakeDeps({
    answer: demoTarget("salon"),
    auth: enterAuth,
    verifyOtp: async () => ({ error: { message: "invalid" } }),
  });
  assert.equal((await enterDemoAccount(otpFails.deps, "salon")).ok, false);
  assert.ok(!otpFails.order.includes("signOutOthers"));

  const signOutFails = fakeDeps({
    answer: demoTarget("salon"),
    auth: enterAuth,
    signOutOthers: async () => ({ error: { message: "network" } }),
  });
  assert.deepEqual(await enterDemoAccount(signOutFails.deps, "salon"), { ok: true, sandboxCopied: null });
});

test("enterDemoAccount: kata sandi diputar dengan nilai acak baru sebelum generateLink", async () => {
  const passwords: string[] = [];
  for (let i = 0; i < 2; i++) {
    const f = fakeDeps({ answer: demoTarget("salon"), auth: enterAuth });
    assert.equal((await enterDemoAccount(f.deps, "salon")).ok, true);
    assert.ok(f.order.indexOf("updateUserById") < f.order.indexOf("generateLink"));
    const call = f.authCalls.find((c) => c.name === "updateUserById")!.arg as Record<string, unknown>;
    assert.equal(call.id, DEMO);
    assert.match(String(call.password), /^[A-Za-z0-9_-]{43}$/);
    passwords.push(String(call.password));
  }
  assert.notEqual(passwords[0], passwords[1]);
});

test("enterDemoAccount: pemutaran kata sandi gagal → BK117 tanpa generateLink atau verifyOtp", async (t) => {
  quiet(t);
  const f = fakeDeps({
    answer: demoTarget("salon"),
    auth: { ...enterAuth, updateUserById: () => ({ data: null, error: { message: "boom" } }) },
  });
  const r = await enterDemoAccount(f.deps, "salon");
  assert.equal(!r.ok && r.error, "BK117");
  assert.ok(!f.authCalls.some((c) => c.name === "generateLink"));
  assert.equal(f.otpCalls.length, 0);
});
