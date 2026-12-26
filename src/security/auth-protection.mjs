/**
 * Liora-only atomic database operations.
 * No database binding or authentication route is enabled.
 */

export const ATTEMPT_LIMIT = 5;
export const WINDOW_MS = 300000;

// Parameters: purpose, server time in Unix milliseconds.
// Reserve before performing verification.
// Exactly one returned row means the attempt is permitted.
export const RESERVE_ATTEMPT_SQL = `
INSERT INTO liora_auth_attempts(purpose, attempted_at)
SELECT ?1, ?2
WHERE (
  SELECT COUNT(*)
  FROM liora_auth_attempts
  WHERE purpose = ?1
    AND attempted_at > ?2 - 300000
) < 5
RETURNING id
`;

// Parameters: verified step, key ID, nonce, ciphertext,
// enrollment timestamp, trusted server time.
// Exactly one returned row means the step was consumed.
// A stale or replaced credential cannot consume a step.
export const CONSUME_TOTP_SQL = `
UPDATE liora_totp
SET last_accepted_step = ?1
WHERE owner_id = 1
  AND revoked_at IS NULL
  AND key_id = ?2
  AND nonce = ?3
  AND secret_ciphertext = ?4
  AND enrolled_at = ?5
  AND ?1 >= 0
  AND ?1 BETWEEN
    CAST(?6 / 30000 AS INTEGER) - 1
    AND CAST(?6 / 30000 AS INTEGER) + 1
  AND (
    last_accepted_step IS NULL
    OR last_accepted_step < ?1
  )
  AND EXISTS (
    SELECT 1 FROM liora_owner
    WHERE id = 1 AND status = 'active'
  )
RETURNING last_accepted_step
`;

// Parameter: trusted server time.
// Retain attempts for 24 hours before pruning.
// Cleanup is not required for rate-limit expiration.
export const PRUNE_ATTEMPTS_SQL = `
DELETE FROM liora_auth_attempts
WHERE attempted_at <= ?1 - 86400000
`;
