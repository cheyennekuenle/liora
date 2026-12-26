# Phase 2E — Persistent authentication protection

## Rate limiting

Five attempts per rolling five-minute window, separately
for passkey assertion and TOTP verification.

Every permitted attempt must be reserved before verification.
Reservations count regardless of authentication outcome.

The atomic INSERT statement prevents simultaneous requests
from exceeding the configured limit.

The limit is global per factor because Liora is owner-only.
This deliberately avoids relying on client-supplied identity
or IP addresses. It can temporarily deny access to the owner
if an attacker reaches the verification endpoint.

## Replay protection

The atomic UPDATE consumes a verified TOTP counter only
when it exceeds the previously accepted counter.

It checks the active owner, non-revoked factor, credential
snapshot and permitted time window.

Exactly one returned row is required for success.

## Future integration requirements

- Use trusted server time and fixed operation purposes.
- Never accept a client-provided verified counter.
- Reserve attempts before performing verification.
- Require a valid passkey continuation before TOTP attempts.
- Deny authentication on database errors or missing results.
- Use the same verified credential snapshot during consumption.
- Consume the challenge and issue the session atomically
  with the replay protection operation.
- Do not issue a session if any required operation fails.
- Handle enrollment separately from active-owner verification.
- Add appropriate edge protections before public deployment.
- Schedule bounded ledger cleanup when storage is integrated.
- Verify concurrency and transaction behaviour on actual D1
  before enabling authentication.

## Current status

SQL operation templates and local SQLite tests only.

No database adapter, live database, authentication route,
credential, environment binding or deployment is enabled.

The Worker remains fail-closed.
