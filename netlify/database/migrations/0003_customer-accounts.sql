-- Liora customer accounts. Additive only: no owner table is read or changed.
-- Email addresses are stored encrypted, with a keyed digest for lookups.
-- All timestamps are Unix milliseconds, except last_accepted_step.

CREATE TABLE liora_members (
  account_id TEXT PRIMARY KEY CHECK (account_id ~ '^[0-9a-f-]{36}$'),
  user_handle BYTEA NOT NULL UNIQUE CHECK (length(user_handle) = 32),
  email_lookup TEXT NOT NULL UNIQUE CHECK (email_lookup ~ '^[0-9a-f]{64}$'),
  email_nonce BYTEA NOT NULL CHECK (length(email_nonce) = 12),
  email_ciphertext BYTEA NOT NULL CHECK (length(email_ciphertext) BETWEEN 17 AND 512),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  -- Until this moment, the verified email address may enroll replacement factors.
  new_keys_until BIGINT CHECK (new_keys_until IS NULL OR new_keys_until >= created_at),
  created_at BIGINT NOT NULL CHECK (created_at >= 0)
);

CREATE TABLE liora_member_passkeys (
  credential_id TEXT PRIMARY KEY
    CHECK (length(credential_id) BETWEEN 1 AND 2048 AND credential_id ~ '^[A-Za-z0-9_-]+$'),
  account_id TEXT NOT NULL REFERENCES liora_members(account_id) ON DELETE CASCADE,
  public_key_cose BYTEA NOT NULL CHECK (length(public_key_cose) BETWEEN 1 AND 4096),
  sign_count BIGINT NOT NULL DEFAULT 0 CHECK (sign_count BETWEEN 0 AND 4294967295),
  created_at BIGINT NOT NULL CHECK (created_at >= 0)
);

CREATE TABLE liora_member_totp (
  account_id TEXT PRIMARY KEY REFERENCES liora_members(account_id) ON DELETE CASCADE,
  nonce BYTEA NOT NULL CHECK (length(nonce) = 12),
  secret_ciphertext BYTEA NOT NULL CHECK (length(secret_ciphertext) BETWEEN 17 AND 256),
  last_accepted_step BIGINT NOT NULL CHECK (last_accepted_step >= 0)
);

-- One row per started registration. Nothing in this table can sign in.
CREATE TABLE liora_member_signups (
  token_hash TEXT PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  account_id TEXT NOT NULL,
  user_handle BYTEA NOT NULL CHECK (length(user_handle) = 32),
  email_lookup TEXT NOT NULL CHECK (email_lookup ~ '^[0-9a-f]{64}$'),
  email_nonce BYTEA NOT NULL,
  email_ciphertext BYTEA NOT NULL,
  -- NULL when the address already has an account: no code can ever match.
  code_hash TEXT CHECK (code_hash IS NULL OR code_hash ~ '^[0-9a-f]{64}$'),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  verified_at BIGINT,
  challenge_hash TEXT,
  challenge_at BIGINT,
  credential_id TEXT,
  public_key_cose BYTEA,
  sign_count BIGINT,
  totp_nonce BYTEA,
  totp_ciphertext BYTEA,
  created_at BIGINT NOT NULL CHECK (created_at >= 0),
  expires_at BIGINT NOT NULL CHECK (expires_at > created_at AND expires_at - created_at <= 1800000),
  CHECK (num_nulls(credential_id, public_key_cose, sign_count, totp_nonce, totp_ciphertext) IN (0, 5)),
  CHECK (credential_id IS NULL OR verified_at IS NOT NULL)
);

-- Single use: a challenge is deleted by the request that spends it.
-- account_id is set once a passkey was verified and the code is awaited.
CREATE TABLE liora_member_challenges (
  challenge_hash TEXT PRIMARY KEY CHECK (challenge_hash ~ '^[0-9a-f]{64}$'),
  purpose TEXT NOT NULL CHECK (purpose IN ('passkey_assertion', 'totp_continuation')),
  account_id TEXT REFERENCES liora_members(account_id) ON DELETE CASCADE,
  created_at BIGINT NOT NULL CHECK (created_at >= 0),
  expires_at BIGINT NOT NULL CHECK (expires_at > created_at AND expires_at - created_at <= 300000),
  CHECK ((purpose = 'totp_continuation') = (account_id IS NOT NULL))
);

CREATE TABLE liora_member_sessions (
  token_hash TEXT PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  account_id TEXT NOT NULL REFERENCES liora_members(account_id) ON DELETE CASCADE,
  issued_at BIGINT NOT NULL CHECK (issued_at >= 0),
  expires_at BIGINT NOT NULL CHECK (expires_at > issued_at AND expires_at - issued_at <= 43200000)
);

CREATE TABLE liora_member_attempts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES liora_members(account_id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('passkey_assertion', 'totp_verification')),
  attempted_at BIGINT NOT NULL CHECK (attempted_at >= 0)
);

CREATE INDEX liora_member_passkeys_account ON liora_member_passkeys(account_id);
CREATE INDEX liora_member_signups_email ON liora_member_signups(email_lookup, created_at);
CREATE INDEX liora_member_signups_created ON liora_member_signups(created_at);
CREATE INDEX liora_member_challenges_expiry ON liora_member_challenges(expires_at);
CREATE INDEX liora_member_sessions_account ON liora_member_sessions(account_id, issued_at);
CREATE INDEX liora_member_sessions_expiry ON liora_member_sessions(expires_at);
CREATE INDEX liora_member_attempts_window ON liora_member_attempts(account_id, purpose, attempted_at);

-- An accepted authenticator step cannot be reset or decreased for one secret.
CREATE FUNCTION liora_member_step_monotonic() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'TOTP step cannot move backwards';
END $$;

CREATE TRIGGER liora_member_step_monotonic
BEFORE UPDATE ON liora_member_totp FOR EACH ROW
WHEN (NEW.secret_ciphertext = OLD.secret_ciphertext AND NEW.last_accepted_step < OLD.last_accepted_step)
EXECUTE FUNCTION liora_member_step_monotonic();

-- No session without an active account and both factors.
CREATE FUNCTION liora_member_session_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM liora_members m
    JOIN liora_member_passkeys p ON p.account_id = m.account_id
    JOIN liora_member_totp t ON t.account_id = m.account_id
    WHERE m.account_id = NEW.account_id AND m.status = 'active'
  ) THEN
    RAISE EXCEPTION 'active member and both factors required';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER liora_member_session_guard
BEFORE INSERT ON liora_member_sessions FOR EACH ROW
EXECUTE FUNCTION liora_member_session_guard();
