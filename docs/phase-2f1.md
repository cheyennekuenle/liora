# Phase 2F.1 — WebAuthn challenge foundation

## Implemented

- 256-bit cryptographically random challenges.
- Canonical unpadded Base64url encoding.
- SHA-256 challenge digests for database storage.
- Five-minute challenge lifetime.
- Owner ID fixed to one.
- Explicit registration and assertion purposes.
- Exact HTTPS origin and RP hostname matching.
- Mandatory user verification configuration.

## Integration requirements

Store only the challenge digest in the existing challenge
table. Return the original challenge to the browser.

Use trusted server configuration for the dedicated origin
and RP ID. Validate ownership of the selected domain and
its public suffix eligibility before production use.

Challenge expiration, purpose binding and atomic single-use
consumption must be enforced during authentication.

A future established WebAuthn library must verify
registration and assertion responses, signatures,
authenticator data, origin, RP ID hash and user verification.

These primitives do not independently authenticate users.

## Deployment status

No real domain has been selected by this module.
Example domains are test fixtures only.

No runtime dependencies, existing files, Worker routes,
database bindings or deployment settings are changed.

The Worker remains fail-closed.
