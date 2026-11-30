# Marky: collecting merchant subscription payments (research 2026-12-01)

## 1. What exists in code, and gaps

| Item | State | Where |
|---|---|---|
| Tier enum STARTER/PRO/STUDIO | exists | `supabase/migrations/20260729000100_init_schema.sql:20`; column `merchants.subscription_tier` default STARTER (line 72); TS `src/types/database.ts:10,156` |
| Tier write protection | column not UPDATE-able by merchant (service role / migration only) | init_schema ~439; `docs/DECISIONS.md:110` |
| Early access | default flipped to STUDIO, all merchants bumped; `EARLY_ACCESS_FREE = true` | `supabase/migrations/20261123000100_free_early_access.sql`; `src/lib/plans.ts` (EARLY_ACCESS_FREE); DECISIONS #40 (~line 620) |
| Plan catalogue | PRO Rp79.000, STUDIO Rp199.000, `monthlyPriceIdr` | `src/lib/plans.ts` PLANS |
| Billing page | read-only: shows plan, quota usage, WhatsApp link "upgrade/downgrade handled manually" | `src/app/dashboard/billing/page.tsx:41-54, 128-140` |
| Tier enforcement | triggers/RPC (quota, service limit, theme, etc.) already live | `plans.ts` doc comment; migrations |
| Payment code | ONLY merchant-gateway code (Midtrans/Xendit of the merchant, DP to merchant account). Webhook looks up a *booking* and verifies with the *merchant's* credential | `src/app/api/webhooks/[provider]/route.ts:93-157`; `src/app/dashboard/payments/*`; `src/lib/crypto/secret-box.ts` |
| Subscription / invoice tables for the platform | NONE (no subscriptions table; `invoice_counters` is for booking/table-order invoices, not Marky->merchant) | grep of migrations |
| Platform-level gateway keys / env | none | grep |

Missing to actually charge:
- Platform gateway account(s) + env keys (separate from merchant credentials), platform webhook route (e.g. `/api/billing/webhooks/[provider]`, add to `ROUTES` + `reserved_usernames` only if top-level; under `/api/*` no change).
- Tables: `merchant_subscriptions` (merchant_id, tier, status ACTIVE/PAST_DUE/CANCELED, provider, provider_customer_id/subscription_id, current_period_start/end, cancel_at_period_end, currency), `billing_invoices` (number, amount, tax, status, period, provider ref, pdf/link), `billing_events` (idempotent webhook log, like `notification_log`). REVOKE ALL from anon/authenticated, grant select own rows only; writes via service role/RPC.
- Recurring charge or monthly invoice + payment link; dunning (retry, reminder via existing Resend/WAHA, grace period, auto-downgrade to STARTER); tier change RPC (`set_merchant_tier` service-role only, since the column is not merchant-writable); downgrade handling when over STARTER limits (1 service, quota 10) - triggers already enforce, need a grace/"over limit" UX.
- Proration: none. Simplest policy: upgrade = charge immediately, new period starts; downgrade = effective at period end. No proration needed.
- Tax invoice: PPN (see section 5), Marky's own invoice numbering (separate from `invoice_counters`), NPWP/NIK capture on merchant, e-Faktur if PKP.
- Flip `EARLY_ACCESS_FREE=false` + revert column default via new migration; notify merchants (`/syarat` text, DECISIONS #40 says "kami kabari dulu").

## 2. Indonesia options

| Provider | Recurring support (per official docs found) | Fees (indicative) | Notes |
|---|---|---|---|
| Xendit Subscriptions (https://docs.xendit.co/recurring) | Plans with weekly/monthly/yearly cycle, anchor date, configurable retries, payment-link fallback, option to deactivate plan after all attempts fail; webhooks: payment session, payment token, subscription plan, per-cycle. Requires channel supporting merchant-initiated transactions: cards (https://docs.xendit.co/credit-cards/subscriptions), e-wallet tokenization via Payments API `wallet_usage` (https://help.xendit.co/hc/en-us/articles/11925080085017). DANA supports tokenization; OVO needs special approval and new onboarding was halted per help center; GoPay Indonesia not confirmed. Proration not mentioned. | Cards ~2.9% + Rp2.000; VA ~Rp4.000-4.500; QRIS ~0.7%; e-wallet ~1.5-2% (third-party/pricing pages mixed; https://www.xendit.co/en/pricing - confirm). Prices ex-VAT except QRIS/ShopeePay. | Merchant already knows Xendit (app supports Xendit connect). Live account needs approval; PT/CV normal. |
| Xendit Invoice + VA/QRIS (non-recurring) | One-off invoice/payment link each month; VA/QRIS cannot auto-debit | as above | The standard workaround for QRIS/VA: cron creates invoice, sends link by WhatsApp/email, merchant pays; unpaid -> dunning. |
| Midtrans Subscription API (https://docs.midtrans.com/reference/create-subscription) | Cards (needs saved 1-click token) and GoPay tokenization; create/get/enable/disable/update/cancel; recurring notification URL; retries; idempotency. GoPay recurring/no-PIN flow must be enabled by Midtrans on the account (https://docs.midtrans.com/reference/gopay-tokenization). GoPay auto-unlinks on phone change. | per Midtrans rate card (not verified here) | Same vendor as merchants' option; good GoPay coverage. |
| DOKU (https://docs.doku.com/subscription-and-billing/flexibill, https://developers.doku.com/accept-payments/direct-api/snap/integration-guide/direct-debit) | FlexiBill auto-debit: card + direct debit, hosted or merchant scheduler. Direct debit tokens need OTP/PIN per payment; docs conflict, only BRI direct debit clearly recurring. | not verified | Enterprise-oriented; sales contact. |
| Duitku, iPaymu | Nothing found in official sources on recurring/tokenized auto-debit. Treat as invoice + payment link/VA/QRIS only. | not verified | Check docs directly before choosing. |

Auto-debit reality: QRIS and VA are never recurring. Only cards, DANA/GoPay (OVO restricted) tokenization, and some bank direct debit are. Many small Indonesian merchants will not link e-wallets, so plan for invoice + link as the default path, auto-debit as an upgrade.

## 3. Global options (merchant of record unless noted)

| Provider | Pays out to Indonesian seller? | Notes / source |
|---|---|---|
| Polar.sh MoR | YES, Indonesia listed under Asia and Pacific payouts (Stripe Connect Express; ignore "invite-only" notice; individuals depend on Stripe support). 4-7 business day payouts. https://polar.sh/docs/merchant-of-record/supported-countries | Polar not registered for Indonesian VAT (listed as requested market) - so Indonesian PPN is NOT removed for IDR customers. Fee ~4%+40c per Polar site (not re-verified). Best-documented option. |
| Paddle | UNCONFIRMED. Sells in 200+ countries; payout via bank/wire with transfer currency chosen; no Indonesia seller list found (country help URL 404). Verify with Paddle sales/onboarding. https://developer.paddle.com/concepts/sell/supported-countries-locales | Strong subscription features (proration, dunning). Requires business verification. |
| Lemon Squeezy | Indonesia IS in bank payout list, BUT site banner: "no longer accepting new sign-ups and will shut down on March 31, 2027" (https://docs.lemonsqueezy.com/help/getting-started/supported-countries). Do not choose. Migrating to Stripe Managed Payments. |
| FastSpring | Not confirmed; no public payout country list. Sales-led. https://fastspring.com/merchant-of-record |
| Dodo Payments | Not confirmed; marketing pages claim 220+ countries incl. Indonesia/IDR (https://dodopayments.com/blogs/mor-in-indonesia). Verify payout and entity requirements. |
| Gumroad | Payout to local bank in local currency, USD10 minimum, 7-day hold; Stripe connect unavailable to Indonesia per third-party article (https://gumroad.com/help/article/13-getting-paid). Poor fit for SaaS subscriptions. |
| Stripe Billing | Indonesia is invite-only; Indonesian accounts accept IDR only, no cross-border, no plugins (https://support.stripe.com/questions/supported-payment-methods-currencies-and-businesses-for-stripe-accounts-in-indonesia). Not usable for global customers directly. Stripe Atlas (US Delaware entity) is the workaround: US entity + US bank, then full Stripe Billing + Tax. Atlas country eligibility not verified here; adds US corporate/tax overhead. |
| PayPal | No official source found on Indonesian business accounts accepting subscriptions; third-party hints Indonesia may be limited. Verify in PayPal Indonesia help before relying. |

## 4. Recommendation

Local (IDR merchants, majority): Xendit as platform biller (or Midtrans if you prefer one vendor; both app-supported already).
- Default: monthly Xendit Invoice (VA, QRIS, e-wallet, card) created by cron 5-7 days before period end, link sent by existing WhatsApp/email; paid -> extend `current_period_end`.
- Upgrade path: Xendit Subscriptions with card or DANA token for auto-charge; per-cycle webhooks drive renewal.
- Grace 7 days PAST_DUE with reminders, then downgrade to STARTER (triggers already clamp).

Global (non-IDR/foreign merchants, if any): Polar.sh MoR (payout to Indonesia documented), Paddle as alternative after confirming payout eligibility. Skip Lemon Squeezy (shutting down), Gumroad, Stripe (unavailable).

Data model/webhook changes:
- New migration: `merchant_subscriptions`, `billing_invoices`, `billing_events` (unique provider event id for idempotency), RLS own-row select only; `set_merchant_tier()` service-role RPC; update `src/types/database.ts` as `type`; add cases to `supabase/tests/99_verify.sql`; error codes in `docs/ERROR-CODES.md`.
- New routes: `/api/billing/checkout` (create invoice/subscription, session-verified with getUser), `/api/billing/webhooks/xendit` and `/polar` (verify callback token/signature with PLATFORM env secret, not merchant credentials; seam `handleX(deps)` pattern for tests), cron `/api/cron/billing` (issue invoices, dunning, expiry).
- UI: `/dashboard/billing` gets Upgrade/Pay/Cancel buttons and invoice list; keep WhatsApp link as fallback; flip `EARLY_ACCESS_FREE`.
- Keep merchant-DP webhook (`src/app/api/webhooks/[provider]/route.ts`) untouched: different trust boundary.

## 5. Indonesian tax notes (verify with a konsultan pajak)
- Digital services/SaaS consumed in Indonesia fall under PPN PMSE rules; foreign providers are appointed collectors by DJP (PMK 48/2020, PMK 81/2024 per search results; https://www.pajak.go.id/pajakdigital). Rate: sources show 12% statutory with 11/12 tax base (effective 11%) - confirm current rule.
- A local Marky (PT/CV) selling subscriptions to Indonesian merchants is a normal domestic supply: if PKP (revenue > Rp4.8 miliar threshold, or voluntary), charge PPN and issue e-Faktur (Coretax); if not PKP, no PPN but PPh on revenue still applies. Merchants who are PKP will ask for faktur pajak with their NPWP/NIK.
- MoR removes: foreign VAT/sales tax collection and filing for its customers. It does NOT remove: your own Indonesian income tax (PPh) on payouts, and Indonesian PPN for Indonesian customers unless the MoR is registered in Indonesia (Polar is not). Use MoR for foreign customers only.

## 6. Risks
- Xendit/Midtrans e-wallet recurring needs account-level approval; OVO restricted, GoPay Indonesia unconfirmed; expect low auto-debit adoption, so invoice+link dunning is core, not optional.
- Fee figures are from third-party pages in part; confirm in the Xendit/Midtrans dashboard rate card. Xendit contract limits for "digital goods/SaaS" category may differ.
- Paddle/Dodo/FastSpring payout to Indonesia unverified; Lemon Squeezy shut down date 2027-03-31.
- Polar and Stripe Connect use USD payouts; FX and Indonesian bank receiving fees; PPh and DHE (export proceeds) reporting for foreign revenue.
- Tax: PPN rate/PKP status uncertain, e-Faktur/Coretax needs accountant; legal identity (PT/CV, NPWP) needed for Xendit live approval.
- Downgrade over-limit UX and trigger-enforced limits can lock merchant data at STARTER; need grace and clear messaging. Early-access promise (`/syarat`, DECISIONS #40) requires advance notice before first charge.
- Search was limited to snippets; several claims (Paddle, Dodo, FastSpring, PayPal, Duitku, iPaymu) are explicitly unconfirmed.
