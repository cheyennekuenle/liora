# Phase 5: Customer accounts and encrypted saving

Customers pay first, then join with an email code, a passkey and an authenticator app. My
Universe opens for them only while the existing billing rules say their
membership is verified. What they and the owner write is saved encrypted and
kept in step on every device they sign in on.

## What is open at the live address

| Path | Who |
| --- | --- |
| `/` | Anyone: the front page (`site/index.html`) |
| `/members/` | Anyone: signing in |
| `/members/join/` | Anyone may open it, but only a paid purchase gets past the first step. See "Payment first" |
| `/members/universe/` | Signed-in customers with a verified membership. See below for everyone else |
| `/assets/js/*`, `/members/start.js` and the other workspace scripts | The owner and customers with a verified membership |
| `/universe/` | The owner, as before. No membership is checked |
| `/administration/` | The signed-in owner only |
| `/api/members/*` | Registration and sign-in |
| `/api/vault/owner`, `/api/vault/member` | That person's own saved data |
| `/api/administration/*` | The signed-in owner only |
| `/api/billing/*` | The existing billing Worker (`docs/phase-3-billing.md`) |

Deploy previews run the same functions with the same checks. Nobody can join, sign
in or save there, because a passkey belongs to one address and previews use a copy
of the data, so My Universe and administration never open on a preview. The door
offers only a rehearsal of joining.

## Settings (production only)

| Name | What it is | Without it |
| --- | --- | --- |
| `LIORA_DATA_KEY` | One random value, 32 or more characters | No customer accounts. The owner's My Universe stays in the browser tab |
| `LIORA_BREVO_API_KEY` | A Brevo API key (`xkeysib-…`) used only to send | Nobody new can join. Existing customers can sign in |
| `LIORA_EMAIL_FROM` | A sender address already verified in Brevo | As above |
| `LIORA_STRIPE_SECRET_KEY` | The restricted key from phase 3 | Nobody new can join and no membership can open. The owner is unaffected |
| `LIORA_STRIPE_WEBHOOK_SECRET` | The signing secret of the webhook below | As above |
| `LIORA_STRIPE_LIVE_ENABLED` | `true`, at launch only | Live Stripe keys are refused |

The webhook address is
`https://liora-fn6r.netlify.app/api/billing/stripe/webhook`. The events are listed in
`docs/phase-3-billing.md`. The live price and payment link IDs recorded there
are built in, and a setting of the same name replaces one.

**Never replace or delete `LIORA_DATA_KEY` once anything is saved.** Everything
encrypted with it, including customers' email addresses and authenticators,
would become unreadable. There is no key rotation yet.

Changes to settings take effect with the next production deploy.

## Payment first

An account can be created only from a paid purchase, and the server alone decides:

1. The visitor gives the email address used at checkout. The answer is always the
   same. A code is sent only if that address has an eligible purchase.
2. Eligible means it would open My Universe but for the owner's approval: an
   approved link and price, a paid period that has not ended, an active
   subscription, no refund or dispute, and not connected to any account.
   `src/billing/registration.mjs` asks `membership.mjs`, so there is one rule.
3. The server asks Stripe directly before sending the code and again before
   creating the account, so a payment, cancellation, refund or dispute counts even
   if its webhook message never arrived. If Stripe cannot answer, nobody joins.
   The restricted key's existing read permissions are meant to cover this.
4. The authenticator step creates the account and connects the
   purchase in one transaction, so neither happens alone. One purchase makes one account.
5. The owner still approves it before My Universe opens.

Nothing in the address of a page, such as a session ID, is read or trusted.
Accounts made before this rule still sign in, and connect a purchase at `/activate`.
**Allow new keys** needs no second purchase. `test/member-registration.test.mjs`
tries each way around the rule.

## Encryption

Each person has a random vault key, stored only in encrypted form. Each record
is encrypted with AES-256-GCM and bound to its vault, name and version, so a row
cannot be read, moved, swapped or rolled back from the database alone. Record
names are stored as keyed digests.

Liora's server holds the outer key, so this is encryption at rest and **not**
end-to-end encryption. Someone who controls both the project's settings and its
database could read saved data. Do not describe it to customers as private from
Liora.

## Saving and devices

- Changes save shortly after they are made, and once more when the page is left.
- Offline changes wait in that browser tab and save when the connection returns.
- If two devices change the same thing, separate fields are combined. If both
  rewrote the same page or note, both versions of the text are kept.
- An edit on one device outlives a removal on another.
- Running timers follow the most recently saved device.

What the owner had in an open browser tab is adopted by the first save.

## Memberships

Access is decided by `src/billing/membership.mjs`, unchanged, on every request:
an approved Liora payment link and price, a paid and active subscription, no
refund or dispute, the purchase connected with a code sent to the buyer's address
(when registering, or at `/activate` for an existing account),
and the owner's approval. A dashboard already open closes when that stops.

Someone without access who opens `/members/universe/` is redirected by the server
(`doorFor` in `src/members/pages.mjs`), and the APIs and scripts refuse them too:

| Who | Sent to | APIs and scripts |
| --- | --- | --- |
| Signed out | `/members/` | 401 |
| Unpaid, payment failed, refunded, disputed or ended | `/pricing` | 403 |
| Paid and waiting for approval, or for Stripe to confirm a renewal | `/account`, so they are not asked to buy twice | 403 |
| Anyone, while Stripe is not connected | `/members/` | 403 |

`test/workspace-access.test.mjs` tries every page, script and API as each of them.

Checkout on the pricing page is open (`CHECKOUT_OPEN` in `site/assets/plans.js`).

## A customer who loses their phone

Choose **Allow new keys** for them in `/administration/`. For 24 hours they can
join again with the same email address, which replaces their passkey and
authenticator, signs out every device and keeps their saved data. Confirm who is
asking first.

## How it is built

- `src/members/` calls `src/security/`, `src/billing/` and `src/owner/`, and writes
  to none of their tables with SQL of its own. `billing.mjs` runs the billing SQL on Postgres.
- `members/public/` holds the pages, and `saving.js` the device's side of saving.
- `netlify/database/migrations/0003` to `0005` add tables. No existing one changes.

## Checks

`npm run check`, `npm test` and
`python3 -m unittest discover -s test -p "*_test.py"`
