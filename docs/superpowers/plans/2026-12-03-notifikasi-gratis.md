# Free Notification Providers (Resend + WAHA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn on email (Resend, also as Supabase Auth SMTP) and WhatsApp (self-hosted WAHA) notifications in production at zero monthly cost.

**Architecture:** The send path already exists: `src/lib/notify/dispatch.ts` reads env through `serverEnv()`, claims a row in `notification_log`, and calls the pure adapters `sendEmail` (`src/lib/notify/email.ts`, Resend REST) and `sendWhatsapp` (`src/lib/notify/whatsapp.ts`, `waha` branch). This plan does not touch that path. It (1) makes the WAHA gateway deployable with a Cloudflare Tunnel sidecar and no public port, (2) adds a smoke script to test both providers before real customers see them, (3) raises a Sentry warning when a send fails so a dead WhatsApp session is noticed, and (4) rolls everything out.

**Tech Stack:** Docker Compose, WAHA Core (NOWEB engine), `cloudflare/cloudflared`, Resend REST API + SMTP, Supabase Auth custom SMTP, `@sentry/nextjs` 11, `tsx`.

**Spec:** `docs/NOTIFIKASI.md` (existing operator guide, updated in Task 1).

## Global Constraints

- Monthly cost: 0. The only allowed spend is a domain (one-time yearly), see Task 0.
- No new npm dependency. Adapters stay pure (no `server-only`, no env), as their header comment says.
- No schema change, no migration.
- Code comments and docs in Indonesian. Names in English.
- WAHA uses a dedicated Marky number, never a personal number. Transactional messages only, no broadcast.
- WAHA port 3000 is never published on the VPS host. Only `cloudflared` reaches it, over the compose network.
- Sentry events never carry a phone number, email address, or message text. Tags: `channel`, `kind`, `provider` only.
- Resend free tier: 3,000 emails/month, 100/day. Shared by Marky notifications and Supabase Auth emails.

## Review Focus

1. **WhatsApp session logged out** (phone unlinked, or phone offline for about 14 days): every WA send returns non-2xx and is logged `FAILED`. Expected: a Sentry warning per failure, so the owner rescans the QR. Test in Task 3.
2. **Resend daily cap (100/day) hit:** Resend returns HTTP 429. Expected: `FAILED` with `resend HTTP 429` in `notification_log` plus a Sentry warning; payment webhook still returns 200. Test in Task 3 (same path as item 1).
3. **VPS reboot:** both containers come back without a manual step and the WA session resumes without a QR rescan. Checked in Task 4, step "Reboot test".
4. **Customer number not on WhatsApp:** expected `FAILED` (or `SENT` if WAHA accepts it silently), never an exception that breaks the webhook. Already pinned by `whatsapp.test.ts` ("HTTP non-2xx dilaporkan sebagai gagal", "fetch yang melempar ... tidak ikut melempar"). Checked live in Task 2 with a non-WA number.
5. **Gateway slow or down:** 10 s timeout per message, webhook still completes. Already pinned by `whatsapp.test.ts` ("fetch yang melempar (timeout/jaringan) tidak ikut melempar"). No new test.

---

### Task 0: Prerequisites (manual, owner)

Not code. Every later task depends on it.

- [ ] **Step 1: Domain on Cloudflare DNS.** Resend refuses to send to anyone except the account owner until a domain is verified, and the tunnel needs a hostname. If Marky has no domain yet, buy the cheapest one (a `.my.id` or `.com`), and set its nameservers to Cloudflare (free plan). Expected: Cloudflare dashboard shows the zone as "Active".
- [ ] **Step 2: Dedicated WhatsApp number.** A prepaid SIM with WhatsApp (or WhatsApp Business) installed on a spare phone. Expected: the number can send and receive a WhatsApp message.
- [ ] **Step 3: VPS.** Oracle Cloud Always Free, shape `VM.Standard.A1.Flex` (ARM, 1 OCPU, 6 GB is plenty), Ubuntu 24.04, Docker Engine + compose plugin installed. Expected: `docker compose version` prints a version. Do not open port 3000 in the Oracle security list.

---

### Task 1: Gateway deploy files (WAHA + Cloudflare Tunnel)

**Files:**
- Modify: `deploy/whatsapp-gateway/compose.yaml`
- Create: `deploy/whatsapp-gateway/.env.example`
- Modify: `docs/NOTIFIKASI.md` (section "WhatsApp (WAHA self-host, gratis)", steps 2–4)

**Interfaces:**
- Produces: a gateway reachable at `https://wa.<domain>` with header `X-Api-Key: <WAHA_API_KEY>`, session `default`. Task 2 and Task 4 use these values as `WHATSAPP_API_URL`, `WHATSAPP_API_KEY`, `WHATSAPP_SESSION`.

- [ ] **Step 1: Pin images.** Look up the newest stable tag on Docker Hub for `devlikeapro/waha` and `cloudflare/cloudflared`. Confirm both support ARM: `docker manifest inspect devlikeapro/waha:<tag> | grep -c arm64` prints at least `1` (same for cloudflared). If the WAHA tag has no arm64, use WAHA's ARM tag variant instead.

- [ ] **Step 2: Rewrite `compose.yaml`.**
  - `waha`: pinned image, `restart: unless-stopped`, `env_file: .env`, keep `WHATSAPP_DEFAULT_ENGINE: NOWEB`, `WHATSAPP_RESTART_ALL_SESSIONS: "True"` and the `waha_sessions` volume. **Remove `ports:`** entirely.
  - Add `cloudflared`: pinned image, `restart: unless-stopped`, `command: tunnel --no-autoupdate run`, `environment: TUNNEL_TOKEN: ${CLOUDFLARE_TUNNEL_TOKEN}`, `depends_on: [waha]`.
  - Update the header comment: tunnel is created in Cloudflare Zero Trust (Networks → Tunnels → Create, type Cloudflared), public hostname `wa.<domain>` → service `http://waha:3000`.

- [ ] **Step 3: Create `.env.example`.**

```bash
# Salin ke .env, lalu isi. Jangan commit .env.
# openssl rand -hex 24
WAHA_API_KEY=
WAHA_DASHBOARD_USERNAME=admin
# openssl rand -hex 16
WAHA_DASHBOARD_PASSWORD=
WHATSAPP_SWAGGER_USERNAME=admin
WHATSAPP_SWAGGER_PASSWORD=
# Token tunnel dari Cloudflare Zero Trust -> Networks -> Tunnels
CLOUDFLARE_TUNNEL_TOKEN=
```

- [ ] **Step 4: Validate.**

Run: `cd deploy/whatsapp-gateway && cp .env.example .env && docker compose config >/dev/null && echo OK; grep -c "ports:" compose.yaml; rm .env`
Expected: `OK`, then `0`.

- [ ] **Step 5: Update `docs/NOTIFIKASI.md`.** Replace step 3 (manual `cloudflared tunnel login/create/route/run` commands and the systemd note) with: create the tunnel in Zero Trust, paste its token into `.env`, `docker compose up -d`. State that port 3000 is never opened. Step 4 (scan QR at `https://wa.<domain>/dashboard`) stays. Add one line: protect `wa.<domain>/dashboard` with Cloudflare Access (free up to 50 users) if the dashboard password feels too thin.

- [ ] **Step 6: Commit.**

```bash
git add deploy/whatsapp-gateway/compose.yaml deploy/whatsapp-gateway/.env.example docs/NOTIFIKASI.md
git commit -m "Gateway WhatsApp lewat Cloudflare Tunnel tanpa port publik"
```

---

### Task 2: Smoke script for both providers

**Files:**
- Create: `scripts/notify-smoke.mts`
- Modify: `package.json` (`scripts`)
- Modify: `docs/NOTIFIKASI.md` (new short section "Uji kirim")

**Interfaces:**
- Consumes: `sendEmail(config: EmailConfig, to: string, message: EmailMessage, fetchImpl?)` from `src/lib/notify/email.ts`; `sendWhatsapp(config: WhatsappConfig, toE164: string, text: string, fetchImpl?)` from `src/lib/notify/whatsapp.ts`. Both return `SendResult = { ok: true } | { ok: false; reason: string }`.
- Produces: `npm run notify:smoke -- --email <addr> --wa <+62...>`. Either flag may be omitted.

Do not import `serverEnv()`: `src/lib/env/server.ts` imports `server-only` and fails outside Next. Read `process.env` directly (`RESEND_API_KEY`, `EMAIL_FROM`, `WHATSAPP_PROVIDER`, `WHATSAPP_API_URL`, `WHATSAPP_API_KEY`, `WHATSAPP_SESSION` defaulting to `default`).

- [ ] **Step 1: Write `scripts/notify-smoke.mts`.** Parse flags with `node:util` `parseArgs`. For each requested channel: if its env is missing, print `<channel>: env belum diisi (<names>)` and mark failed; else send one message (subject/text `Uji notifikasi Marky`, HTML `<p>Uji notifikasi Marky</p>`) and print `<channel>: OK` or `<channel>: GAGAL <reason>`. Exit code 1 if any requested channel failed, 0 otherwise, 2 if neither flag was given.

- [ ] **Step 2: Add the npm script.** `"notify:smoke": "tsx --env-file-if-exists=.env.local scripts/notify-smoke.mts"` (plain `--env-file` crashes when `.env.local` is absent).

- [ ] **Step 3: Verify the no-flag and missing-env paths.**

Run: `npm run notify:smoke; echo "exit=$?"` → expect a usage line and `exit=2`.
Run: `RESEND_API_KEY= EMAIL_FROM= npx tsx scripts/notify-smoke.mts --email a@example.com; echo "exit=$?"` → expect `email: env belum diisi (RESEND_API_KEY, EMAIL_FROM)` and `exit=1`.

- [ ] **Step 4: Typecheck.** Run: `npm run typecheck`. Expected: no errors.

- [ ] **Step 5: Document.** In `docs/NOTIFIKASI.md` add "Uji kirim": pull production env with `vercel env pull .env.local --environment=production`, run `npm run notify:smoke -- --email <alamat Anda> --wa <nomor Anda>`, delete `.env.local` afterwards if it holds production secrets.

- [ ] **Step 6: Commit.**

```bash
git add scripts/notify-smoke.mts package.json docs/NOTIFIKASI.md
git commit -m "Skrip uji kirim email dan WhatsApp"
```

---

### Task 3: Sentry warning when a send fails

**Files:**
- Modify: `src/lib/notify/dispatch.ts` (`settle`, `deliver`, around lines 141–169)
- Create: `src/lib/notify/failure-alert.ts`
- Test: `src/lib/notify/failure-alert.test.ts`

**Interfaces:**
- Produces: `reportSendFailure(input: { channel: NotificationChannel; kind: NotificationKind; reason: string }, capture?: (message: string, context: { level: "warning"; tags: Record<string, string> }) => void): void` in `failure-alert.ts`. Default `capture` is `Sentry.captureMessage` from `@sentry/nextjs` (a no-op when no DSN, matching the project's "Sentry mati tanpa DSN").
- `provider` tag is the part of `reason` before the first space or colon (`"waha HTTP 401"` → `waha`, `"resend: TimeoutError"` → `resend`). Message is fixed: `"[notify] gagal mengirim"`. `reason` goes in tag `reason` truncated to 200 chars. Adapter reasons never contain recipient data; keep it that way.

- [ ] **Step 1: Write the failing tests** in `failure-alert.test.ts` (`node:test`, `node:assert/strict`, style of `whatsapp.test.ts`):
  - `"gagal WAHA dilaporkan dengan tag channel, kind, provider"`: call with `{ channel: "WHATSAPP", kind: "BOOKING_PAID_CUSTOMER", reason: "waha HTTP 401" }` and a recording `capture`; assert one call, message `"[notify] gagal mengirim"`, `level: "warning"`, tags `{ channel: "WHATSAPP", kind: "BOOKING_PAID_CUSTOMER", provider: "waha", reason: "waha HTTP 401" }`.
  - `"kuota Resend habis (429) dilaporkan"`: reason `"resend HTTP 429"` → tag `provider: "resend"`.
  - `"reason panjang dipotong 200 karakter"`: reason of 500 chars → `tags.reason.length === 200`.

- [ ] **Step 2: Run to verify failure.** Run: `npx tsx --conditions=react-server --test src/lib/notify/failure-alert.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement `reportSendFailure`** in `failure-alert.ts`.

- [ ] **Step 4: Wire it.** In `deliver`, after `send()` resolves or throws, when the result is `{ ok: false }` call `reportSendFailure({ channel, kind, reason: result.reason })` before `settle`. `SKIPPED` never reports. A throw from `reportSendFailure` must not stop `settle`: wrap it in `try/catch` with `console.error`.

- [ ] **Step 5: Run tests.** Run: `npm run test:unit`. Expected: all pass, including the 3 new tests.

- [ ] **Step 6: Commit.**

```bash
git add src/lib/notify/failure-alert.ts src/lib/notify/failure-alert.test.ts src/lib/notify/dispatch.ts
git commit -m "Laporkan notifikasi gagal ke Sentry"
```

---

### Task 4: Production rollout (manual, owner, in this order)

Not code. Do it after Tasks 1–3 are merged and deployed.

- [ ] **Step 1: Resend domain.** resend.com → Domains → Add domain (`<domain>`, region closest to Indonesia offered). Add the SPF, DKIM, and MX records it lists into Cloudflare DNS with proxy **off** (grey cloud). Expected: Resend shows the domain "Verified".
- [ ] **Step 2: Resend key.** API Keys → Create, permission *Sending access*, domain `<domain>`. Store it in a password manager.
- [ ] **Step 3: Vercel env (email).** Production: `RESEND_API_KEY=re_...`, `EMAIL_FROM=Marky <notifikasi@<domain>>`.
- [ ] **Step 4: Supabase Auth SMTP.** Supabase → Authentication → Emails → SMTP Settings → enable custom SMTP: host `smtp.resend.com`, port `465`, username `resend`, password = Resend key, sender `notifikasi@<domain>`, name `Marky`. Then Authentication → Rate Limits → emails per hour: `30`. Expected: "Lupa password" on `/lupa-password` delivers to an outside inbox (Gmail) within a minute, not in spam.
- [ ] **Step 5: Gateway up.** On the VPS: copy `deploy/whatsapp-gateway/`, `cp .env.example .env`, fill every value, `docker compose up -d`. In Cloudflare Zero Trust, set the tunnel public hostname `wa.<domain>` → `http://waha:3000`. Expected: `curl -s -H "X-Api-Key: $WAHA_API_KEY" https://wa.<domain>/api/sessions` returns JSON, and `curl -s -o /dev/null -w "%{http_code}" http://<VPS-public-IP>:3000` fails to connect.
- [ ] **Step 6: Link number.** Open `https://wa.<domain>/dashboard`, log in, start session `default`, scan the QR from the Marky phone (Linked devices). Expected: session status `WORKING`.
- [ ] **Step 7: Vercel env (WhatsApp).** Production: `WHATSAPP_PROVIDER=waha`, `WHATSAPP_API_URL=https://wa.<domain>`, `WHATSAPP_API_KEY=<WAHA_API_KEY>`, `WHATSAPP_SESSION=default`. Redeploy.
- [ ] **Step 8: Smoke.** Run `npm run notify:smoke -- --email <your inbox> --wa <your personal number>` with production env (Task 2 docs). Expected: `email: OK`, `whatsapp: OK`, both messages arrive. Then `--wa <a number not on WhatsApp>`: expect no crash; note whether WAHA reports `OK` or `GAGAL`.
- [ ] **Step 9: End to end.** On a real (non-demo) merchant, create a booking with mode `ON_SITE` or `REQUEST` using your own number and email. Expected: `notification_log` rows for that booking show `SENT` for `EMAIL` and `WHATSAPP`; the booking detail dialog shows the same history. Demo accounts never send, by design.
- [ ] **Step 10: Reboot test.** `sudo reboot` the VPS, wait 2 minutes, rerun the WhatsApp smoke. Expected: `whatsapp: OK` without rescanning the QR.
- [ ] **Step 11: Failure alert.** Temporarily set Vercel `WHATSAPP_API_KEY=wrong`, redeploy, run Step 9 again. Expected: `notification_log` shows `FAILED` with `waha HTTP 401`, and Sentry shows `[notify] gagal mengirim` with tag `provider: waha`. Restore the key and redeploy.
- [ ] **Step 12: Web push (optional, free).** `npx web-push generate-vapid-keys`, set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:notifikasi@<domain>` in Vercel, redeploy.

---

## Later (not in this plan)

- Move WhatsApp to the official WhatsApp Cloud API once Marky earns revenue: one new `case` in `sendWhatsapp`, approved message templates, per-conversation fees.
- Supabase Auth email templates in Indonesian/English (still Supabase defaults).
- A WhatsApp bot that replies to customers (inbound webhook + LLM, paid).
