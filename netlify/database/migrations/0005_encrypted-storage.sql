-- Liora's encrypted storage. Every vault has its own random key, itself
-- encrypted by a key that is never in the database. Additive only.

CREATE TABLE liora_vaults (
  -- 'owner', or 'member:' and an account ID. Set by the server, never by a request.
  vault_id TEXT PRIMARY KEY CHECK (vault_id = 'owner' OR vault_id ~ '^member:[0-9a-f-]{36}$'),
  key_id TEXT NOT NULL CHECK (length(key_id) BETWEEN 1 AND 100),
  key_nonce BYTEA NOT NULL CHECK (length(key_nonce) = 12),
  wrapped_key BYTEA NOT NULL CHECK (length(wrapped_key) = 48),
  -- Counts every saved change, so a device can ask only for what is new.
  version BIGINT NOT NULL DEFAULT 0 CHECK (version >= 0),
  created_at BIGINT NOT NULL CHECK (created_at >= 0)
);

-- One row per task, page, note and so on. The database sees neither what a row
-- is nor what it says: record_id is a keyed digest, and the rest is encrypted.
CREATE TABLE liora_vault_records (
  vault_id TEXT NOT NULL REFERENCES liora_vaults(vault_id) ON DELETE CASCADE,
  record_id TEXT NOT NULL CHECK (record_id ~ '^[0-9a-f]{64}$'),
  version BIGINT NOT NULL CHECK (version >= 1),
  nonce BYTEA NOT NULL CHECK (length(nonce) = 12),
  ciphertext BYTEA NOT NULL CHECK (length(ciphertext) BETWEEN 17 AND 262144),
  updated_at BIGINT NOT NULL CHECK (updated_at >= 0),
  PRIMARY KEY (vault_id, record_id)
);

CREATE UNIQUE INDEX liora_vault_records_version ON liora_vault_records(vault_id, version);
