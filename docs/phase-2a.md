# Liora Phase 2A — Session-token primitives

This step adds a cryptographically random 32-byte opaque token, canonical
base64url validation, SHA-256 digest for future storage, strict host-cookie
parsing, and secure cookie serialization. The Worker remains unchanged and
rejects every request. No token is actually issued to a browser.

The 60-minute cookie maximum age is a provisional design choice for Liora.
Enforce absolute expiry (and any future idle limit) server-side in the actual
session store. A cookie alone is never proof of authentication. A stored
digest must be looked up against a valid, non-revoked session tied to the owner
after verified passkey and MFA ceremonies; handling of CSRF, rotation,
revocation, rate limits, recovery and login is still pending.

Do not deploy. No accounts, bindings, domains, databases, existing
application settings, or dependencies are changed by this checkpoint.

## Validation
```sh
npm run check
npm test
```

Security references:
- OWASP Session Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- MDN Secure cookie configuration: https://developer.mozilla.org/en-US/docs/Web/Security/Practical_implementation_guides/Cookies
