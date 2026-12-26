-- Liora owner enrollment by private invitation. Additive only.
-- Holds no name, email address or invitation: only SHA-256 digests of codes.

-- One row per spent invitation. The primary key makes each one single-use.
CREATE TABLE liora_owner_invitations (
  invitation_hash TEXT PRIMARY KEY CHECK (invitation_hash ~ '^[0-9a-f]{64}$'),
  consumed_at BIGINT NOT NULL CHECK (consumed_at >= 0)
);

-- Factors wait here until both are proven. Nothing in this table can sign in.
CREATE TABLE liora_owner_enrollments (
  token_hash TEXT PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  invitation_hash TEXT NOT NULL CHECK (invitation_hash ~ '^[0-9a-f]{64}$'),
  challenge_hash TEXT NOT NULL REFERENCES liora_auth_challenges(challenge_hash) ON DELETE CASCADE,
  created_at BIGINT NOT NULL CHECK (created_at >= 0),
  expires_at BIGINT NOT NULL
    CHECK (expires_at > created_at AND expires_at - created_at <= 900000),
  credential_id TEXT,
  public_key_cose BYTEA,
  sign_count BIGINT,
  key_id TEXT,
  nonce BYTEA,
  secret_ciphertext BYTEA,
  CHECK (num_nulls(credential_id, public_key_cose, sign_count, key_id, nonce, secret_ciphertext) IN (0, 6))
);

-- Ties a totp_continuation challenge to the passkey that was just verified.
CREATE TABLE liora_owner_continuations (
  challenge_hash TEXT PRIMARY KEY
    REFERENCES liora_auth_challenges(challenge_hash) ON DELETE CASCADE,
  credential_id TEXT NOT NULL REFERENCES liora_passkeys(credential_id)
);

CREATE TABLE liora_owner_invitation_attempts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attempted_at BIGINT NOT NULL CHECK (attempted_at >= 0)
);

CREATE INDEX liora_owner_invitation_attempts_window
ON liora_owner_invitation_attempts(attempted_at);
