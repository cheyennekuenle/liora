# Liora Phase 2C — Authenticator-secret encryption

This module uses Web Crypto AES-256-GCM with fresh random 96-bit nonces and a
128-bit authentication tag. The key is imported as a non-extractable
CryptoKey. Associated data binds ciphertext to Liora's TOTP purpose,
format version, singleton owner and key identifier. The helper accepts
only binary authenticator secrets 20–64 bytes long; future enrollment
will generate a suitably random seed.

No live keys or secrets are generated, persisted or bound to the Worker.
Test keys and secrets are random, ephemeral and local.

Cloud deployment will require a dedicated Liora secret provider and managed
key lifecycle, including secure backup/recovery and rotation. Never commit
the raw key, never reuse it across apps, never log authenticator secrets.
The caller must persist the ciphertext, nonce and key identifier together,
and use the matching key for authenticated decryption. Non-extractability
is defense in depth, not protection against a fully compromised runtime.
Random nonces must not be reused with a key; enforce low invocation volume
and rotation policy when wiring real storage.

This module encrypts TOTP seeds only; it does not verify TOTP codes or
encrypt notes, tasks, journals or other productivity data. Actual owner
bootstrap, passkey/TOTP verification, replay resistance, rate limiting,
session authorization, encryption key lifecycle and integration are pending.
The Worker is unchanged and remains fail-closed.

Validation: npm run check; npm test; run the existing in-memory SQL tests.
No production deployment, database migration or account change.

References:
- MDN AesGcmParams: https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams
- OWASP Cryptographic Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html
- OWASP Key Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html
