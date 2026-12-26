# Liora Phase 2B — Authentication database schema
This adds an initial, standalone SQLite-compatible migration and in-memory tests.
It does not create or bind a Cloudflare database. No owner or secrets are seeded.

- Single owner record, pending by default, with random user handle to be supplied at bootstrap.
- Public passkey credential records, encrypted TOTP material fields, challenge hashes and session hashes.
- Foreign keys and constraints, challenge-consumption and TOTP-step monotonicity guards.
- New sessions require an active owner and non-revoked stored factors.
- Provisional five-minute challenge and one-hour absolute session maximum.

These are storage constraints, not authentication proof. Trusted verifier code
must still validate WebAuthn ceremonies, encrypt/decrypt TOTP secrets with a
separately managed key, atomically consume challenges and TOTP steps, prevent
replay, enforce expiry and current owner/factor status on every session lookup,
revoke sessions, and guard all state-changing routes. Schema alone does not
prove that verification, encryption or rate limiting occurred.

Validate locally:
```sh
npm run check
npm test
python3 -m unittest discover -s test -p auth_schema_test.py -v
```
No production migration, deployments, or external system calls are authorized.
SQLite tests are not Cloudflare D1 runtime verification.
