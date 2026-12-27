# Phase 4: Owner enrollment and sign-in

The owner opens My Universe at Liora's own address with a private invitation
(once), a passkey and an authenticator app. No membership, email address or name
is asked for or stored.

## What is open at the live address

| Path | Who |
| --- | --- |
| `/owner/` | Anyone may see the sign-in page |
| `/universe/` | The signed-in owner only; everyone else is sent to `/owner/` |
| `/api/owner/*` | The sign-in API |
| `/assets/css`, `sky`, `fonts` | Anyone: design files with no private data |
| `/assets/js` | The owner and members with access. Six files the sign-in pages need are open to anyone (`OPEN_SCRIPT` in `src/owner/pages.mjs`) |

The membership pages are unchanged and every other path still returns 503.
Deploy previews show `/owner/` but never enroll or sign anyone in, because a
passkey belongs to one address and previews use a copy of the data.

## Settings (production only)

| Name | What it is |
| --- | --- |
| `LIORA_OWNER_INVITATION` | The invitation code: 24 or more characters, chosen by the owner |
| `LIORA_TOTP_KEY` | A different random value, 32 or more characters. The authenticator secret is encrypted with a key derived from it |

Changes to either take effect with the next production deploy. If either is
missing or weak, nobody can enroll. Without the key, nobody can sign in either.

## Enrolling

1. The invitation is compared by digest. Ten tries are allowed in five minutes.
2. The browser creates a passkey. User verification is mandatory.
3. The authenticator secret is encrypted and shown once, as a QR code and a key.
4. A correct code spends the invitation, stores both factors and activates the
   owner in one transaction. Until then, nothing stored can sign in.

The owner then signs in normally, which proves that both factors work.

## Signing in

The passkey opens a five-minute step for the authenticator code. A correct code
that has not been used before opens a session of at most one hour. The existing
limit of five attempts in five minutes applies to each factor. An unknown
passkey is refused without using up the owner's attempts.

## Lost phone, new address or suspected misuse

Set a new `LIORA_OWNER_INVITATION` and deploy. Enrolling with it revokes the old
passkey, authenticator and every session. The same applies if Liora's main
address changes, or if `LIORA_TOTP_KEY` is lost or replaced.
Whoever can edit this project's settings on Netlify can therefore re-enroll, so
protect that account as carefully as Liora itself.

## How it is built

- `src/security/` and `migrations/` are unchanged. `src/owner/` calls them.
- `netlify/database/migrations/0001` is the same schema for Postgres, which is
  what Netlify runs. `0002` adds only enrollment tables.
- `src/owner/database.mjs` runs the existing SQL on Postgres. Every transaction
  takes one lock, because the limits were written for a database with one writer.
- `src/owner/pages.mjs` serves the existing My Universe page and adds
  `owner/public/universe.js` for signing out and for closing on expiry.
- `@simplewebauthn/server` verifies passkeys, as phase 2F.1 asked for.

## Not included

Saving what the owner adds to My Universe. Phase 5 adds it
(`docs/phase-5-customers.md`).

## Checks

`npm run check`, `npm test` and
`python3 -m unittest discover -s test -p "*_test.py"`
