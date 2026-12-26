-- Liora Phase 2B: independent owner-only authentication storage.
-- All timestamps are integer Unix milliseconds, except last_accepted_step.
-- This migration creates no account, credentials, session, or data bindings.

CREATE TABLE liora_owner (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  user_handle BLOB NOT NULL UNIQUE CHECK (length(user_handle) = 32),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'disabled')),
  created_at INTEGER NOT NULL CHECK (created_at >= 0)
) STRICT;

CREATE TABLE liora_passkeys (
  credential_id TEXT PRIMARY KEY NOT NULL
    CHECK (length(credential_id) BETWEEN 1 AND 2048
      AND credential_id NOT GLOB '*[^A-Za-z0-9_-]*'),
  owner_id INTEGER NOT NULL REFERENCES liora_owner(id),
  public_key_cose BLOB NOT NULL CHECK (length(public_key_cose) BETWEEN 1 AND 4096),
  sign_count INTEGER NOT NULL DEFAULT 0 CHECK (sign_count BETWEEN 0 AND 4294967295),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at >= created_at)
) STRICT;

CREATE TABLE liora_totp (
  owner_id INTEGER PRIMARY KEY REFERENCES liora_owner(id),
  key_id TEXT NOT NULL CHECK (length(key_id) BETWEEN 1 AND 100),
  nonce BLOB NOT NULL CHECK (length(nonce) = 12),
  secret_ciphertext BLOB NOT NULL CHECK (length(secret_ciphertext) BETWEEN 17 AND 256),
  enrolled_at INTEGER NOT NULL CHECK (enrolled_at >= 0),
  last_accepted_step INTEGER CHECK (last_accepted_step >= 0),
  revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at >= enrolled_at)
) STRICT;

CREATE TABLE liora_auth_challenges (
  challenge_hash TEXT PRIMARY KEY NOT NULL
    CHECK (length(challenge_hash) = 64 AND challenge_hash NOT GLOB '*[^0-9a-f]*'),
  owner_id INTEGER NOT NULL REFERENCES liora_owner(id),
  purpose TEXT NOT NULL
    CHECK (purpose IN ('passkey_registration', 'passkey_assertion', 'totp_continuation', 'totp_enrollment')),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  expires_at INTEGER NOT NULL
    CHECK (expires_at > created_at AND expires_at - created_at <= 300000),
  consumed_at INTEGER CHECK (consumed_at IS NULL OR
    (consumed_at >= created_at AND consumed_at < expires_at))
) STRICT;

CREATE TABLE liora_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL
    CHECK (length(token_hash) = 64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  owner_id INTEGER NOT NULL REFERENCES liora_owner(id),
  credential_id TEXT NOT NULL REFERENCES liora_passkeys(credential_id),
  passkey_verified_at INTEGER NOT NULL CHECK (passkey_verified_at >= 0),
  totp_verified_at INTEGER NOT NULL CHECK (totp_verified_at >= passkey_verified_at),
  issued_at INTEGER NOT NULL
    CHECK (issued_at >= totp_verified_at AND issued_at - passkey_verified_at <= 300000),
  expires_at INTEGER NOT NULL
    CHECK (expires_at > issued_at AND expires_at - issued_at <= 3600000),
  revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at >= issued_at)
) STRICT;

CREATE INDEX liora_passkeys_owner ON liora_passkeys(owner_id);
CREATE INDEX liora_challenges_expiry ON liora_auth_challenges(expires_at);
CREATE INDEX liora_sessions_owner ON liora_sessions(owner_id);
CREATE INDEX liora_sessions_expiry ON liora_sessions(expires_at);

-- Bootstrap must start pending; no seeded or pre-approved owner.
CREATE TRIGGER liora_owner_insert_pending
BEFORE INSERT ON liora_owner
WHEN NEW.status <> 'pending'
BEGIN
  SELECT RAISE(ABORT, 'owner must start pending');
END;

-- Activation requires an enrolled, non-revoked passkey and TOTP record.
CREATE TRIGGER liora_owner_activate_guard
BEFORE UPDATE OF status ON liora_owner
WHEN NEW.status = 'active' AND (
  NOT EXISTS (SELECT 1 FROM liora_passkeys
              WHERE owner_id = NEW.id AND revoked_at IS NULL)
  OR NOT EXISTS (SELECT 1 FROM liora_totp
                 WHERE owner_id = NEW.id AND revoked_at IS NULL)
)
BEGIN
  SELECT RAISE(ABORT, 'both authentication factors required');
END;

-- A consumed challenge cannot be made reusable by an update.
CREATE TRIGGER liora_challenge_consumption_immutable
BEFORE UPDATE OF consumed_at ON liora_auth_challenges
WHEN OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS NOT OLD.consumed_at
BEGIN
  SELECT RAISE(ABORT, 'challenge already consumed');
END;

-- A recorded TOTP step cannot be reset or decreased within the enrolled factor.
CREATE TRIGGER liora_totp_step_monotonic
BEFORE UPDATE OF last_accepted_step ON liora_totp
WHEN OLD.last_accepted_step IS NOT NULL
 AND (NEW.last_accepted_step IS NULL OR NEW.last_accepted_step < OLD.last_accepted_step)
BEGIN
  SELECT RAISE(ABORT, 'TOTP step cannot move backwards');
END;

CREATE TRIGGER liora_session_insert_guard
BEFORE INSERT ON liora_sessions
WHEN NOT EXISTS (
  SELECT 1 FROM liora_owner AS o
  JOIN liora_passkeys AS p ON p.owner_id = o.id
  JOIN liora_totp AS t ON t.owner_id = o.id
  WHERE o.id = NEW.owner_id AND o.status = 'active'
    AND p.credential_id = NEW.credential_id AND p.revoked_at IS NULL
    AND t.revoked_at IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'active owner and both factors required');
END;
