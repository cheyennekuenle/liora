# Phase 2D — Authenticator verification

## Security design

- RFC 6238 TOTP with HMAC-SHA-1 for authenticator compatibility.
- Six-digit codes and 30-second periods.
- Random 160-bit enrollment secrets.
- Unpadded Base32 enrollment encoding.
- Fixed clock tolerance of one period in either direction.
- Non-extractable HMAC signing keys.
- Fixed-length code comparison without early character exit.
- Compatibility with Phase 2C AES-256-GCM encryption.
- No external runtime dependencies.

## Replay protection

Verification returns a matching counter or null.
Previously consumed counters are rejected.

Before issuing any session, the future authentication
handler must atomically consume the matched counter
in persistent storage. Concurrent reuse must fail.

The verifier alone does not provide persistent replay
protection, request throttling or complete authentication.

## Future integration requirements

- Server-controlled verification time.
- Atomic database-backed replay protection.
- Persistent rate limits and challenge expiration.
- Secure enrollment and confirmation.
- Dedicated Liora encryption key provisioning.
- No logging of secrets or authenticator codes.

## Deployment status

No authentication routes are enabled.
No database migration or live credential is created.
The Worker remains fail-closed.
No deployment is authorized by this phase.
