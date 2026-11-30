# Merchant payment gateways: current state + options (research date 2026-12-01)

Paths relative to /Users/michael/orca/workspaces/project-booka/jaeger. Facts marked [V] were read from official docs on 2026-12-01 (URL cited); [M] = from memory/secondary source, verify before building.

## 1. Current architecture

| Concern | Where | Notes |
|---|---|---|
| Provider enum | `src/types/database.ts:24` `PaymentProvider = "MIDTRANS" \| "XENDIT"`; SQL `create type public.payment_provider` in `supabase/migrations/20260729000100_init_schema.sql:22` | Adding a value = new migration (`alter type ... add value`) + types + `99_verify.sql` case |
| Adapter interface | `src/lib/payments/types.ts:77-88` `PaymentProviderAdapter { createCheckout, createQrisCharge, verifyWebhookSignature }` | Params carry `amount` (integer Rupiah, types.ts:10), `environment`, one `credential` string, optional `webhookToken` |
| Registry | `src/lib/payments/index.ts:8-11` `ADAPTERS: Record<PaymentProvider, ...>`; `getAdapter()` | Compile-time exhaustive: new enum value forces new adapter |
| Midtrans | `src/lib/payments/midtrans.ts`: QRIS `/v2/charge` (l.48-60, `gross_amount`), Snap (l.133-153), SHA512 signature verify (l.173-195) | |
| Xendit | `src/lib/payments/xendit.ts`: `/qr_codes` (l.52, `currency:"IDR"` l.61), `/v2/invoices` (l.94, `currency:"IDR"` l.100), `x-callback-token` timing-safe compare (l.127-158) | Only hard-coded IDR in adapters |
| Connect (OAuth) | `src/app/api/payments/[provider]/connect/route.ts` (state cookie, redirect), `callback/route.ts`; config `src/lib/payments/oauth-config.ts:26-46` | Midtrans/Xendit OAuth URLs are placeholders (oauth-config.ts:14-25); clientId empty -> "not_configured". Real path today = manual keys |
| Manual keys | `src/app/dashboard/payments/{page,provider-card,manual-key-dialog,actions}.tsx` (`saveManualKey` actions.ts:48) | Server Key / Secret Key + Xendit webhook token pasted by merchant |
| Credential storage | `lib/payments/credentials.ts` (`storeMerchantCredential` l.~95, `loadMerchantCredential` l.~40), RPC `upsert_payment_credential` / `get_payment_credential` (migration `20260730000600`), tables `public.payment_connections` (unique merchant+provider) + `private.payment_credentials` | Columns: access_token_encrypted, refresh_token_encrypted, webhook_token_encrypted. Enough for API key + secret; Stripe account id has no column |
| Encryption | `src/lib/crypto/secret-box.ts`: AES-256-GCM, key `TOKEN_ENCRYPTION_KEY`, AAD = merchantId:provider:field (l.58-61), format `v1.<iv>.<ct>.<tag>` | Provider in AAD is a string, so new providers need no re-encrypt |
| Provider choice | `lib/payments/charge-booking.ts:19-39` `findChargeProvider` (merchants.active_payment_provider else first ACTIVE connection), `select-connection.ts:26` | One provider per merchant at a time |
| Booking charge | `chargeBooking` charge-booking.ts:47-97 -> `getAdapter().createQrisCharge`; called from `src/app/api/bookings/route.ts:273`, `src/app/api/pesanan/[token]/bayar/route.ts:97`. Stores QR string in `bookings.payment_url`, order id in `payment_reference`, provider in `payment_provider` | **Booking path is QRIS-only** (client renders QR string). Card/redirect providers need a "redirect URL" result, not `qrString` |
| Table-order charge | `src/lib/orders/checkout.ts:39-78` -> `createCheckout` (Snap / Xendit Invoice), RPC `start_order_payment`; settle via `src/lib/orders/webhook.ts` -> RPC `settle_order_payment` (amount check, BK102) | Already redirect-style; good template |
| Webhook | `src/app/api/webhooks/[provider]/route.ts`: `parseProviderParam` (404 unknown), order webhook branch l.269-270, booking `handleWebhook` l.93-210; id/status mapping in `lib/payments/webhook-status.ts:27-63` (hard-coded per provider); URL builder `webhook-url.ts` | Lookup by `payment_reference`+`payment_provider`, then merchant credential, then signature verify, then idempotent `PENDING -> PAID`. **Booking webhook does not compare paid amount** (order webhook does) |
| Route param parse | `oauth-config.ts:53-56` `parseProviderParam` hard-codes the two names | |
| Currency | No currency column anywhere (grep migrations: none for bookings/services/merchants). `numeric(12,2)` prices (init_schema.sql:161,271); `formatRupiah` `src/lib/format.ts:7` used in ~146 places; `id-ID`/Asia/Jakarta assumptions; notification templates in Rupiah | **IDR is implicit app-wide**, not only in adapters |
| Min/max | `src/lib/booking/payment-mode.ts:10` `MIN_ONLINE_CHARGE=1500` (QRIS min, mirrors SQL in `create_booking`, migration `20261115000500`), `:13` `MAX_ONLINE_CHARGE=10_000_000` (trigger BK037, migration `20261124000200`), DECISIONS #? line ~625 | Both are QRIS limits applied to every online mode (FULL/DEPOSIT/REQUEST). Must become per-provider/currency |
| Sandbox/prod | `payment_connections.environment`, read per row | Good, keep |

### Effort to add a provider (same-currency IDR, e.g. DOKU/Duitku/iPaymu): ~2-4 days
1. Migration: enum value; `database.ts`; `99_verify.sql`.
2. New `src/lib/payments/<x>.ts` adapter + tests; register in `index.ts`.
3. Extend `parseProviderParam`, `extractProviderOrderId`, `mapProviderStatus` (webhook-status.ts) , `oauth-config.ts` (if no OAuth, skip), manual-key dialog fields (some need 2 secrets: merchant code + key -> pack into `credential` JSON or use `webhookToken` slot), provider card copy, `docs/ERROR-CODES.md`, guide content (`src/lib/guide/content.ts`).
4. Webhook models vary: Midtrans=signature in body, Xendit=static token header, Mollie=id-only then re-fetch (needs API call with credential inside the webhook handler, not supported by `verifyWebhookSignature` sync boolean signature), Stripe=HMAC over raw body (handler currently JSON-parses first; needs raw text).

### Effort for a non-IDR / non-QR provider (Stripe, Mollie, PayPal): ~2-4 weeks
- Per-merchant `currency` (+ minor-unit rules: IDR 0 dp, USD/EUR 2 dp, JPY/VND 0 dp). Touches: schema (`merchants.currency` or `merchant_settings`), services/bookings/orders snapshot, `create_booking`, `court_price`/`courtPrice()` rounding (two sources must stay identical), `order_tax`/`orderTotals()`, `payment-mode.ts` mins/max, all `formatRupiah` call sites, notifications, invoices, voucher math, analytics.
- Adapter interface: add `createPaymentLink(...) -> { redirectUrl }` generalization of `createCheckout`; make booking path support redirect (not just QR); `verifyWebhookSignature` needs raw body + async/refetch variant.
- Connect UX: OAuth/Account-Link flow (Stripe, Mollie, PayPal) needs `external_account_id` column (Stripe `acct_...`, Mollie profile id) and refresh-token rotation; `payment_connections.provider` unique per merchant is fine.
- Timezone: `Asia/Jakarta` assumption (grep) -> per-merchant tz for non-ID merchants (separate workstream, out of payments scope but blocks EU/US merchants).

## 2. Provider comparison

"Direct to merchant" = funds settle to merchant's own provider account, platform never in the flow of funds.

| Provider | Merchant connects own account? | Merchant countries | Methods / currencies | Webhook model | Who pays fees | Platform KYC / MT burden |
|---|---|---|---|---|---|---|
| **Stripe** | Yes. (a) Connect **Standard**-type account: platform creates account + Account Link, or links existing via OAuth (OAuth "not recommended for new platforms", Stripe-Account header on API calls) [V: docs.stripe.com/connect/oauth-standard-accounts, /connect/standard-accounts]. Standard is now "legacy" naming; new platforms use Accounts v2 / controller properties [V]. (b) Merchant-supplied restricted key (`rk_`) [M], needs no platform registration, but Stripe ToS/support posture for platforms holding customer keys unverified | Standard sign-up: US, DE, most EU, UK, CA, AU, NZ, JP, SG, MY, TH, HK, AE, BR, MX, CH, NO... **Indonesia = "Preview, contact sales"; Philippines, Vietnam not listed; India preview** [V: stripe.com/global, 2026-12-01] | Cards, Apple/Google Pay, SEPA DD, Klarna, PayPal, Link, iDEAL, Bancontact, etc. (EU), PromptPay (TH), PayNow (SG), FPX/GrabPay (MY) [M]. 135+ currencies | `payment_intent.succeeded` / Checkout `checkout.session.completed`, HMAC-SHA256 `Stripe-Signature` over raw body; Connect webhooks carry `account` id [M/V] | Merchant (direct charges on their account); platform can add application fee (do not, to stay out of funds flow) | Standard: Stripe does KYC, holds the merchant relationship, merchant liable for disputes/refunds. Platform not a money transmitter for direct charges [M, get counsel sign-off] |
| **PayPal** | Yes via Partner Referrals (Commerce Platform / multiparty) onboarding sellers, payments go to seller's PayPal [M]. Docs page read gave no country/flow detail [V partial: developer.paypal.com/docs/multiparty/] | ~200 markets for receiving; partner program approval required [M] | PayPal wallet, cards (Advanced), Pay Later, Venmo (US); 25 currencies | Webhooks w/ verify-webhook-signature API call (cert chain) [M] | Merchant | PayPal onboards + holds KYC; partner must be approved and sign agreements; heavier partner process than Stripe |
| **Square** | OAuth for existing sellers, seller gets funds direct [M] | Card payments via API: US, CA, AU, JP, UK, IE, FR, ES. **Germany not listed** [V: squareup.com/help article 4956 via search, developer.squareup.com/docs/international-development] | Cards, wallets, Cash App Pay (US) | `x-square-hmacsha256-signature` over notification URL + body [M] | Merchant | Square KYC |
| **Mollie** | Yes: **Mollie Connect OAuth**; Docs: "Do not use API keys for third party integrations, use OAuth" [V: docs.mollie.com/reference/authentication]. Connect for Platforms: merchants own payment, refunds, disputes; Mollie does verification/risk [V: docs.mollie.com/docs/connect-overview]. (Connect for Marketplaces = platform owns payment, **avoid**) | Europe (NL, DE, BE, FR, AT, ES, IT, IE, UK, etc.) [M]; not US/SEA | iDEAL, Bancontact, SEPA DD, cards, PayPal, Klarna, Apple Pay, Przelewy24, Wero (new) ; EUR + ~30 currencies [M]. **giropay shut down mid-2024** [V: help.mollie.com giropay FAQ] | POST with only `id`; status NOT in payload, no signature; must fetch payment via API (next-gen webhooks beta add events) [V: docs.mollie.com/docs/webhooks] | Merchant (Mollie fees); optional app fees | Mollie KYC, partner agreement; direct merchant funds |
| **Adyen for Platforms** | Platform-onboarded sub-merchants, requires Adyen contract, heavy | EU/US/UK/AU etc. | Everything | HMAC | Negotiated | Platform-model, likely PSP-of-record obligations; too heavy [M] |
| **Xendit** | Manual secret key (today). OAuth placeholder only. | ID, PH, MY, TH, VN (core 5; SG/HK secondary) [V: docs.xendit.co regional account via search] | ID: QRIS, VA, e-wallets, cards (IDR). PH: PHP/USD, GCash, Maya, cards. TH: THB PromptPay. VN: VND. MY: MYR FPX [V partial / M] | Static `x-callback-token` [current code] | Merchant | None for platform |
| **Midtrans** | Manual server key (today); OAuth URLs unverified | ID only | QRIS, VA, e-wallets, cards, IDR | SHA512 signature in body (current code) | Merchant | None |
| **DOKU** | Merchant-supplied client id + secret key [M] | ID | VA, QRIS, e-wallet, cards; IDR. SNAP / non-SNAP, signature headers [V search: developers.doku.com] | HMAC / RSA (SNAP) signature | Merchant | None |
| **Duitku** | Merchant key from dashboard project; production after KYC [V search: docs.duitku.com] | ID | QRIS, VA, e-wallet, retail; IDR | MD5/SHA callback signature [M] | Merchant | None |
| **iPaymu** | Merchant VA number + API key; callback `X-Signature` HMAC-SHA256 keyed by VA number [V: docs.ipaymu.com/en/docs/callback] | ID | QRIS, VA, e-wallet; IDR | HMAC header | Merchant | None; reputation/ops risk vs Midtrans/Xendit [M] |
| **Tripay** | API key + private key [M, not verified] | ID | QRIS, VA, retail | HMAC-SHA256 callback sig [M] | Merchant | None |
| **PayMongo** | Merchant secret key (test/live pairs); webhooks created per account via API [V: developers.paymongo.com/docs/securing-webhook] | PH | GCash, Maya, cards, QR Ph, GrabPay [M]; PHP | `Paymongo-Signature` `t,te,li` HMAC-SHA256, retries 1/5/30 min [V] | Merchant | None |
| **Opn Payments (Omise)** | Merchant secret key; separate webhook secret [V: docs.omise.co/api-webhooks] | TH, JP, SG, MY [M] | PromptPay, cards, PayNow, JP konbini; THB/JPY/SGD/MYR | `Omise-Signature` + `Omise-Signature-Timestamp`, HMAC-SHA256 of `ts.body`, base64 secret [V] | Merchant | None |
| **Razorpay** | Partner program (India and Malaysia) onboard merchants only in partner's registered country [V: razorpay.com/docs/partners/]; merchant-supplied keys also work [M] | IN (MY partner) | UPI, cards, netbanking; INR | HMAC-SHA256 `X-Razorpay-Signature` [M] | Merchant | India-only partner entity requirement; low priority |
| **2C2P** | Merchant-id + secret, enterprise contract/onboarding, JWT-signed callbacks [M, not researched] | SEA (TH, SG, MY, ID, PH, VN, MM) | Cards, QR, wallets | JWT | Contracted | Sales-led; skip |

### Germany/EU method relevance
- Cards (Visa/MC, Apple/Google Pay): baseline. SEPA Direct Debit / SEPA transfer: common; DD slow to settle (days) and refundable by customer 8 weeks: poor for booking deposits. PayPal: very high share in DE. Klarna (Pay now / Sofort-successor): high. **giropay is dead since 2024** [V: Mollie FAQ, Stripe support.stripe.com/questions/availability-of-giropay-june-2024-update, heise]; successor **Wero** (EPI) rolling out in e-commerce 2025+ [V heise, verify current coverage]. Sofort now via Klarna.
- Coverage: Stripe = cards, SEPA, Klarna, PayPal (as Stripe method), Link; Mollie = cards, SEPA, PayPal, Klarna, iDEAL, Bancontact; PayPal direct = PayPal+cards. [M] for per-method availability, verify per account country.

## 3. Recommendation

Shortlist (add in this order):

| # | Provider | Covers | Why | Mode |
|---|---|---|---|---|
| 1 | **Stripe** (Connect, Standard/direct charges; fall back to merchant-supplied restricted key for self-serve) | US, DE/EU, UK, SG, MY, TH, HK, AU, JP | Single integration for most of the non-ID world; cards + SEPA + Klarna + PayPal + local methods; merchant owns KYC, disputes, funds | Account Link/OAuth with `Stripe-Account`, Checkout Session redirect |
| 2 | **Xendit** regional (already integrated for ID) extend to PH/TH/VN/MY | PH, TH, VN, MY | Adapter exists; need currency + country-specific methods (PromptPay, GCash). Cheapest SEA win | Existing manual key flow |
| 3 | **Mollie Connect** (optional, EU) | DE/NL/BE/FR/AT with iDEAL, Bancontact, SEPA, Klarna, PayPal, Wero | Better local method mix than Stripe for NL/BE; OAuth fits "merchant's own account". Skip if Stripe adequate for DE | OAuth, "Connect for Platforms" (NOT Marketplaces) |
| 4 | **PayPal** (optional) | DE/US wallet share | Partner approval process; add only if merchants ask. Alternative: enable PayPal via Stripe/Mollie |  |

Keep Midtrans + Xendit for ID. Do not add DOKU/Duitku/iPaymu/Tripay until an ID merchant needs them (same IDR model, ~3 days each, reputational variance). PayMongo/Opn only if Xendit PH/TH coverage proves insufficient. Skip Adyen, 2C2P, Square (no DE), Razorpay.

Resulting data-model/UX changes:
1. `merchants.currency` (ISO 4217, default IDR) + `merchants.country` + `timezone`; money helpers keyed by currency (minor units); `formatRupiah` -> `formatMoney(amount, currency, locale)`. `create_booking`/`court_price`/`order_tax` rounding per currency; keep SQL/TS twins identical.
2. Replace `MIN/MAX_ONLINE_CHARGE` with a per-provider+currency limits table (`provider-limits.ts`): QRIS IDR 1.500-10jt; Stripe min ~0.50 USD/EUR [M].
3. `payment_connections`: add `external_account_id text` (Stripe acct id / Mollie profile), `currency`, `country`; webhook secret slot already exists (`webhook_token_encrypted`).
4. Adapter interface: generalize to `createPayment({amount, currency, ...}) -> { kind: "qr", qrString } | { kind: "redirect", url }`; booking path (`chargeBooking`) and `BookingFlow` must handle redirect; webhook verify gets raw body, may refetch status (Mollie). Make webhook booking path compare paid amount+currency (currently missing for bookings).
5. Provider catalogue by country: `/dashboard/payments` shows only providers valid for merchant country (ID -> Midtrans/Xendit; others -> Stripe/Mollie/...). Provider-card copy and DP-mode defaults (QRIS wording) switch by region; "QRIS" labels in `docs/design` and landing become method-neutral outside ID.
6. i18n: UI Indonesian-only today; EU/US merchants and customers need English/German (separate project, likely bigger than payments).

## 4. Open risks

- **Legal/KYC**: With Standard/direct-charge + merchant-owned keys platform is not in the flow of funds; this avoids money-transmitter licensing in principle, but obtain counsel sign-off per region (EU PSD2 "commercial agent" exclusion, US state MTL). Do not take application fees or hold funds; do not use Mollie "Marketplaces", Stripe destination/separate charges, or PayPal fee-holding. Connect platform registration/approval with Stripe, Mollie, PayPal required before OAuth works; Stripe Indonesia only in preview [V].
- **Storing merchant secret keys** (Xendit/Midtrans/PayMongo/Opn model): liability if leaked; AES-GCM already; prefer restricted/limited-scope keys and OAuth where available. Stripe `rk_` platform use: confirm with Stripe ToS.
- **Currency**: implicit IDR across schema, SQL functions, UI, invoices, notifications (~146 format call sites); zero-decimal vs 2-decimal; mixing currencies in analytics/quotas (transaction quota enforcement counts Rupiah?). Plan tiers priced in IDR: foreign merchants' subscription billing is a separate question (Marky's own billing provider).
- **Refunds/disputes**: today no refund API in adapters. Customer-initiated cancel/refund policy needs provider refund calls (Stripe/Mollie) done with merchant credential; chargebacks hit merchant, but customers contact platform. SEPA DD 8-week refund window.
- **Tax/invoicing**: EU VAT, German invoice requirements (Pflichtangaben, GoBD, e-invoicing for B2B from 2025-2028 [M]), US sales tax; current invoice + `order_tax` model is Indonesian PPN-style.
- **Privacy**: GDPR (DPA, data transfer to ID/Supabase region, cookie consent for pixels F11), already partially covered by /privasi but Indonesia-specific.
- **Webhook reliability**: no polling fallback if webhook missed (DECISIONS #44 accepts); Mollie/Stripe flows need reconciliation job. Untested in sandbox for Midtrans/Xendit today.
- **Unverified items**: marked [M] above; Stripe key-based platform use, Square/PayPal country lists, per-method availability by country, DOKU/Duitku/Tripay auth details, Wero coverage.

## Sources (read 2026-12-01)
- https://stripe.com/global
- https://docs.stripe.com/connect/oauth-standard-accounts
- https://docs.stripe.com/connect/standard-accounts
- https://docs.mollie.com/docs/connect-overview
- https://docs.mollie.com/reference/authentication
- https://docs.mollie.com/docs/webhooks
- https://help.mollie.com/hc/en-us/articles/19745480480786-Giropay-Depreciation-FAQ
- https://support.stripe.com/questions/availability-of-giropay-june-2024-update
- https://heise.de/-9764396
- https://developer.paypal.com/docs/multiparty/
- https://developer.squareup.com/docs/international-development/payments , https://square.com/help/us/en/article/4956
- https://developers.paymongo.com/docs/securing-webhook
- https://docs.omise.co/api-webhooks
- https://docs.ipaymu.com/en/docs/callback , https://docs.duitku.com , https://developers.doku.com
- https://razorpay.com/docs/partners/
- https://docs.xendit.co/docs/global-account (regional account search result)
