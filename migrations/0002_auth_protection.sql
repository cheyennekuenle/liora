-- Liora Phase 2E: persistent authentication attempt ledger.
-- No seeded accounts, credentials or live database changes.

CREATE TABLE liora_auth_attempts (
  id INTEGER PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (
    purpose IN ('passkey_assertion', 'totp_verification')
  ),
  attempted_at INTEGER NOT NULL CHECK (
    attempted_at >= 0
  )
) STRICT;

CREATE INDEX liora_auth_attempts_window
ON liora_auth_attempts(purpose, attempted_at);
