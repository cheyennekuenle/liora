-- Liora owner authentication for Netlify Database (Postgres).
-- A faithful port of migrations/0001_auth_foundation.sql and
-- migrations/0002_auth_protection.sql: same tables, columns, limits and guards.
-- The originals are unchanged. No owner, credential or session is seeded.
-- All timestamps are Unix milliseconds, except last_accepted_step.

CREATE TABLE liora_owner (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  user_handle BYTEA NOT NULL UNIQUE CHECK (length(user_handle) = 32),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'disabled')),
  created_at BIGINT NOT NULL CHECK (created_at >= 0)
);

CREATE TABLE liora_passkeys (
  credential_id TEXT PRIMARY KEY
    CHECK (length(credential_id) BETWEEN 1 AND 2048
      AND credential_id ~ '^[A-Za-z0-9_-]+$'),
  owner_id INTEGER NOT NULL REFERENCES liora_owner(id),
  public_key_cose BYTEA NOT NULL CHECK (length(public_key_cose) BETWEEN 1 AND 4096),
  sign_count BIGINT NOT NULL DEFAULT 0 CHECK (sign_count BETWEEN 0 AND 4294967295),
  created_at BIGINT NOT NULL CHECK (created_at >= 0),
  revoked_at BIGINT CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE TABLE liora_totp (
  owner_id INTEGER PRIMARY KEY REFERENCES liora_owner(id),
  key_id TEXT NOT NULL CHECK (length(key_id) BETWEEN 1 AND 100),
  nonce BYTEA NOT NULL CHECK (length(nonce) = 12),
  secret_ciphertext BYTEA NOT NULL CHECK (length(secret_ciphertext) BETWEEN 17 AND 256),
  enrolled_at BIGINT NOT NULL CHECK (enrolled_at >= 0),
  last_accepted_step BIGINT CHECK (last_accepted_step >= 0),
  revoked_at BIGINT CHECK (revoked_at IS NULL OR revoked_at >= enrolled_at)
);

CREATE TABLE liora_auth_challenges (
  challenge_hash TEXT PRIMARY KEY CHECK (challenge_hash ~ '^[0-9a-f]{64}$'),
  owner_id INTEGER NOT NULL REFERENCES liora_owner(id),
  purpose TEXT NOT NULL
    CHECK (purpose IN ('passkey_registration', 'passkey_assertion', 'totp_continuation', 'totp_enrollment')),
  created_at BIGINT NOT NULL CHECK (created_at >= 0),
  expires_at BIGINT NOT NULL
    CHECK (expires_at > created_at AND expires_at - created_at <= 300000),
  consumed_at BIGINT CHECK (consumed_at IS NULL OR
    (consumed_at >= created_at AND consumed_at < expires_at))
);

CREATE TABLE liora_sessions (
  token_hash TEXT PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  owner_id INTEGER NOT NULL REFERENCES liora_owner(id),
  credential_id TEXT NOT NULL REFERENCES liora_passkeys(credential_id),
  passkey_verified_at BIGINT NOT NULL CHECK (passkey_verified_at >= 0),
  totp_verified_at BIGINT NOT NULL CHECK (totp_verified_at >= passkey_verified_at),
  issued_at BIGINT NOT NULL
    CHECK (issued_at >= totp_verified_at AND issued_at - passkey_verified_at <= 300000),
  expires_at BIGINT NOT NULL
    CHECK (expires_at > issued_at AND expires_at - issued_at <= 3600000),
  revoked_at BIGINT CHECK (revoked_at IS NULL OR revoked_at >= issued_at)
);

CREATE TABLE liora_auth_attempts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('passkey_assertion', 'totp_verification')),
  attempted_at BIGINT NOT NULL CHECK (attempted_at >= 0)
);

CREATE INDEX liora_passkeys_owner ON liora_passkeys(owner_id);
CREATE INDEX liora_challenges_expiry ON liora_auth_challenges(expires_at);
CREATE INDEX liora_sessions_owner ON liora_sessions(owner_id);
CREATE INDEX liora_sessions_expiry ON liora_sessions(expires_at);
CREATE INDEX liora_auth_attempts_window ON liora_auth_attempts(purpose, attempted_at);

-- Bootstrap must start pending; no seeded or pre-approved owner.
CREATE FUNCTION liora_owner_insert_pending() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'owner must start pending';
END $$;

CREATE TRIGGER liora_owner_insert_pending
BEFORE INSERT ON liora_owner FOR EACH ROW
WHEN (NEW.status <> 'pending')
EXECUTE FUNCTION liora_owner_insert_pending();

-- Activation requires an enrolled, non-revoked passkey and TOTP record.
CREATE FUNCTION liora_owner_activate_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM liora_passkeys WHERE owner_id = NEW.id AND revoked_at IS NULL)
    OR NOT EXISTS (SELECT 1 FROM liora_totp WHERE owner_id = NEW.id AND revoked_at IS NULL)
  THEN
    RAISE EXCEPTION 'both authentication factors required';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER liora_owner_activate_guard
BEFORE UPDATE OF status ON liora_owner FOR EACH ROW
WHEN (NEW.status = 'active')
EXECUTE FUNCTION liora_owner_activate_guard();

-- A consumed challenge cannot be made reusable by an update.
CREATE FUNCTION liora_challenge_consumption_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'challenge already consumed';
END $$;

CREATE TRIGGER liora_challenge_consumption_immutable
BEFORE UPDATE OF consumed_at ON liora_auth_challenges FOR EACH ROW
WHEN (OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at)
EXECUTE FUNCTION liora_challenge_consumption_immutable();

-- A recorded TOTP step cannot be reset or decreased within the enrolled factor.
CREATE FUNCTION liora_totp_step_monotonic() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'TOTP step cannot move backwards';
END $$;

CREATE TRIGGER liora_totp_step_monotonic
BEFORE UPDATE OF last_accepted_step ON liora_totp FOR EACH ROW
WHEN (OLD.last_accepted_step IS NOT NULL
  AND (NEW.last_accepted_step IS NULL OR NEW.last_accepted_step < OLD.last_accepted_step))
EXECUTE FUNCTION liora_totp_step_monotonic();

CREATE FUNCTION liora_session_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM liora_owner AS o
    JOIN liora_passkeys AS p ON p.owner_id = o.id
    JOIN liora_totp AS t ON t.owner_id = o.id
    WHERE o.id = NEW.owner_id AND o.status = 'active'
      AND p.credential_id = NEW.credential_id AND p.revoked_at IS NULL
      AND t.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'active owner and both factors required';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER liora_session_insert_guard
BEFORE INSERT ON liora_sessions FOR EACH ROW
EXECUTE FUNCTION liora_session_insert_guard();
