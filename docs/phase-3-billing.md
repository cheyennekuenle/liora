# Phase 3: Stripe memberships

## What exists

- `site/`: the pricing, activation, membership and owner approval pages.
  Netlify serves these. They hold no secrets and decide nothing.
- `src/billing/`: a separate Cloudflare Worker (`liora-billing`) for webhooks,
  claims, approvals and Stripe's customer portal.
- `migrations/0003_billing.sql`: new billing tables only.

`src/index.mjs`, `src/security/`, the earlier migrations and `wrangler.jsonc`
are unchanged. Nothing is deployed to Cloudflare.

## What is deliberately closed

| Switch | Where | Current value |
| --- | --- | --- |
| Checkout buttons | `CHECKOUT_OPEN` in `site/assets/plans.js` | `true`, opened by the owner on 2026-12-27 |
| Sign-in link | `SIGN_IN_URL` in `site/assets/plans.js` | `null` |
| Customer sign-in | `authenticateCustomer` in `src/billing/worker.mjs` | refuses everyone |
| Code emails | `sendClaimCode` in `src/billing/worker.mjs` | not connected |
| Live Stripe keys | `LIORA_STRIPE_LIVE_ENABLED` | unset, so live keys are refused |

The billing Worker answers 503 to everything while any setting is missing.

## When a member has access

All of these must be true, and they are checked on every read:

1. The purchase came through one of the four approved Payment Links.
2. A Stripe invoice for an approved Price is paid, and its period has not ended.
3. Stripe reports the subscription as `active` or `past_due`.
4. No full refund or dispute is outstanding.
5. The owner approved the purchase.
6. A signed-in account proved control of the purchasing email. The first account
   to do so keeps the purchase permanently.

Webhook contents are used only to find the object to look up. State always
comes from Stripe's API, so old, repeated or reordered events cannot restore access.

## Rules from the owner

- People are authorized by the owner after they pay.
- A full refund or a dispute removes access immediately. Partial refunds do not.
  The owner can restore access deliberately on the approval page.

## Rules still to be decided

The strictest reading applies until the owner decides.

- **Renewal gap.** Stripe usually collects a renewal about an hour after the
  period ends. With no grace period, members lose access for that time.
- **Declined applicants.** There is no rule for refunding someone who has paid
  but is not approved. Refunds are made by hand in Stripe.
- **Dispute inquiries and won disputes.** An inquiry counts as a dispute, and
  winning one does not restore access automatically.
- **Changing plans.** Keep this off in the customer portal until decided.

## Before launch

Phase 5 (`docs/phase-5-customers.md`) runs this Worker on Netlify's database and
supplies items 1 to 3: customer accounts, the owner's approvals and email. The
Worker's routes and rules are unchanged. `src/billing/registration.mjs` adds the
check that lets only paid customers register.

1. **Customer accounts (needs approval).** `liora_owner` permits one account and
   no sign-in route exists. Add customer accounts, then pass
   `authenticateCustomer(request, env)` to `createBillingWorker`. It must return
   a stable account ID from a verified session, after any required MFA.
2. **Owner sign-in.** Approvals use the existing passkey and authenticator
   session tables. The owner can now sign in on Netlify (`docs/phase-4-owner.md`),
   but this Worker reads a separate D1 database, so the two are not connected yet.
3. **Email delivery.** Choose a provider and pass `sendClaimCode({ to, code }, env)`.
4. **Product.** No workspace features exist to sell yet.
5. **Legal.** Publish terms, a privacy policy and a refund policy.

## Stripe setup

Do all of this in **test mode** first, using test copies of the four products
and links. Test objects have different IDs from the live ones below.

### 1. API key

Create a restricted key named "Liora billing" with these permissions only:

- Read: Subscriptions, Checkout Sessions, Invoices, Charges
- Write: Customer portal

If Stripe reports a missing permission on a test event, add only the one it names.
Do not reuse a key from another application.

### 2. Webhook

Endpoint: `LIORA_PUBLIC_URL` followed by `/api/billing/stripe/webhook`

Events:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `invoice.paid`
- `invoice.payment_failed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `charge.refunded`
- `charge.dispute.created`

Any API version works for the endpoint. The Worker pins its own requests to
`2026-09-30.endive`.

### 3. Payment Links

On each link, set the confirmation page to redirect to `LIORA_PUBLIC_URL`
followed by `/activate`. No parameters are needed, and none are trusted.
`/activate` sends new customers on to create their account (`/members/join/`),
and lets someone already signed in connect the purchase to the account they have.

Product descriptions shown at checkout promise features that do not exist yet
("advanced productivity tools", "expanded storage", "powerful insights"). Edit
them before launch, and correct the spelling "Montly" in Celestial monthly.

### 4. Customer portal

- Turn on: update payment method, invoice history, cancel subscription.
- Set cancellation to **at end of billing period**.
- Turn off: switching plans, and changing quantities.

## Settings for the billing Worker

Set secrets with `npx wrangler secret put NAME -c wrangler.billing.jsonc`.
The IDs are not secret, but storing them the same way keeps them together.

| Name | Live value |
| --- | --- |
| `LIORA_STRIPE_SECRET_KEY` | secret, from step 1 |
| `LIORA_STRIPE_WEBHOOK_SECRET` | secret, from step 2 |
| `LIORA_PUBLIC_URL` | `https://` and the chosen domain, with no trailing slash |
| `LIORA_STRIPE_LIVE_ENABLED` | `true`, at launch only |
| `LIORA_STRIPE_CELESTIAL_MONTHLY_PRICE_ID` | `price_1Uql6FGaoGnqpzwtaerZxvg9` |
| `LIORA_STRIPE_CELESTIAL_ANNUAL_PRICE_ID` | `price_1Uql72GaoGnqpzwtJWsxDufB` |
| `LIORA_STRIPE_INFINITY_MONTHLY_PRICE_ID` | `price_1Uql8kGaoGnqpzwtqZ2JzuFP` |
| `LIORA_STRIPE_INFINITY_ANNUAL_PRICE_ID` | `price_1UqlD6GaoGnqpzwtKJrj2HdI` |
| `LIORA_STRIPE_CELESTIAL_MONTHLY_PAYMENT_LINK_ID` | `plink_1UqlK9GaoGnqpzwt2zm1gyEZ` |
| `LIORA_STRIPE_CELESTIAL_ANNUAL_PAYMENT_LINK_ID` | `plink_1UqlIaGaoGnqpzwtjgGs72o6` |
| `LIORA_STRIPE_INFINITY_MONTHLY_PAYMENT_LINK_ID` | `plink_1UqlGYGaoGnqpzwt1ieS6Ek2` |
| `LIORA_STRIPE_INFINITY_ANNUAL_PAYMENT_LINK_ID` | `plink_1UqlFHGaoGnqpzwte7VLSmap` |

The live IDs were read from the public checkout pages on 2026-12-26. Compare
them with the Stripe dashboard before use.

## Cloudflare setup

1. Create a D1 database for Liora only. Put its ID in `wrangler.billing.jsonc`.
2. Apply the migrations to it with `npx wrangler d1 migrations apply`.
3. Route `/api/billing/*` on Liora's domain to `liora-billing`, with all other
   paths going to Netlify. Pages and billing must share one domain, because the
   existing session cookie is locked to a single host.

## Test-mode rehearsal

Local tests use a stand-in for Stripe. Before opening checkout, repeat these
with Stripe test mode, `stripe listen` and test clocks:

- Buy each of the four plans, and check the tier, approval and claim.
- Pay with a delayed method, one success and one failure.
- Renew, fail a renewal, then recover it.
- Cancel, and pass the end of the period.
- Refund partly, refund fully, and open a dispute with card 4000 0000 0000 0259.
- Resend an old event from the dashboard after cancelling.

## Local checks

```sh
npm run check
npm test
python3 -m unittest discover -s test -p "*_test.py"
```
