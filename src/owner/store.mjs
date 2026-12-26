/** Owner SQL. Each multi-step rule runs in one transaction and fails closed. */
import { CONSUME_TOTP_SQL, PRUNE_ATTEMPTS_SQL, RESERVE_ATTEMPT_SQL } from "../security/auth-protection.mjs";

export const ENROLLMENT_LIFETIME_MS = 900000;
export const SESSION_LIFETIME_MS = 3600000;
const HOUR_MS = 3600000;
const DAY_MS = 86400000;
const INVITATION_ATTEMPTS = 10;

/** Thrown inside a transaction to undo it. Never reaches the visitor. */
class Refused extends Error {}

export function createOwnerStore(db) {
  const on = target => (sql, ...params) => target.prepare(sql).bind(...params);
  const run = on(db);

  /** True only when every step held. Real database errors still propagate. */
  async function atomically(work) {
    try {
      await db.transaction(tx => work(on(tx)));
      return true;
    } catch (error) {
      if (error instanceof Refused) return false;
      throw error;
    }
  }
  async function exactlyOne(statement) {
    if ((await statement.all()).length !== 1) throw new Refused();
  }

  const insertChallenge = (sql, { challengeHash, purpose, createdAt, expiresAt }) => sql(`
    INSERT INTO liora_auth_challenges(challenge_hash, owner_id, purpose, created_at, expires_at)
    VALUES(?1, 1, ?2, ?3, ?4)
  `, challengeHash, purpose, createdAt, expiresAt).all();

  const consumeChallenge = (sql, challengeHash, purpose, now) => sql(`
    UPDATE liora_auth_challenges SET consumed_at = ?3
    WHERE challenge_hash = ?1 AND purpose = ?2 AND consumed_at IS NULL
      AND created_at <= ?3 AND expires_at > ?3
    RETURNING challenge_hash
  `, challengeHash, purpose, now);

  const pruneChallenges = (sql, now) =>
    sql("DELETE FROM liora_auth_challenges WHERE expires_at <= ?1", now - HOUR_MS).all();

  return {
    async ownerStatus() {
      return (await run("SELECT status FROM liora_owner WHERE id = ?1", 1).first())?.status ?? null;
    },

    async invitationSpent(invitationHash) {
      return (await run("SELECT 1 AS found FROM liora_owner_invitations WHERE invitation_hash = ?1",
        invitationHash).first()) !== null;
    },

    /** Counted before the code is compared. False means too many tries. */
    async reserveInvitationAttempt(now) {
      return db.transaction(async tx => {
        const sql = on(tx);
        await sql("DELETE FROM liora_owner_invitation_attempts WHERE attempted_at <= ?1", now - DAY_MS).all();
        return (await sql(`
          INSERT INTO liora_owner_invitation_attempts(attempted_at)
          SELECT ?1 WHERE (SELECT COUNT(*) FROM liora_owner_invitation_attempts
            WHERE attempted_at > ?1 - 300000) < ${INVITATION_ATTEMPTS}
          RETURNING id
        `, now).first()) !== null;
      });
    },

    /** Uses the existing five-in-five-minutes limit for each factor. */
    async reserveAttempt(purpose, now) {
      return db.transaction(async tx => {
        const sql = on(tx);
        await sql(PRUNE_ATTEMPTS_SQL, now).all();
        return (await sql(RESERVE_ATTEMPT_SQL, purpose, now).first()) !== null;
      });
    },

    /** Returns the owner's random handle, creating a pending owner if needed. */
    async beginEnrollment({ tokenHash, invitationHash, challenge, newHandle, now }) {
      return db.transaction(async tx => {
        const sql = on(tx);
        await sql(`INSERT INTO liora_owner(id, user_handle, status, created_at)
          VALUES(1, ?1, 'pending', ?2) ON CONFLICT (id) DO NOTHING`, newHandle, now).all();
        await pruneChallenges(sql, now);
        // Starting again replaces any unfinished attempt, and its secret.
        await sql("DELETE FROM liora_owner_enrollments").all();
        await insertChallenge(sql, challenge);
        await sql(`INSERT INTO liora_owner_enrollments(token_hash, invitation_hash, challenge_hash, created_at, expires_at)
          VALUES(?1, ?2, ?3, ?4, ?5)`,
        tokenHash, invitationHash, challenge.challengeHash, now, now + ENROLLMENT_LIFETIME_MS).all();
        return (await sql("SELECT user_handle FROM liora_owner WHERE id = ?1", 1).first()).user_handle;
      });
    },

    findEnrollment: (tokenHash, invitationHash, now) => run(`
      SELECT challenge_hash, credential_id, key_id, nonce, secret_ciphertext
      FROM liora_owner_enrollments
      WHERE token_hash = ?1 AND invitation_hash = ?2 AND created_at <= ?3 AND expires_at > ?3
    `, tokenHash, invitationHash, now).first(),

    consumeChallenge: async (challengeHash, purpose, now) =>
      (await consumeChallenge(run, challengeHash, purpose, now).all()).length === 1,

    /** Holds the verified passkey and encrypted secret. Neither can sign in yet. */
    async holdFactors(tokenHash, { credentialId, publicKey, signCount, keyId, nonce, secretCiphertext }) {
      return (await run(`
        UPDATE liora_owner_enrollments SET credential_id = ?2, public_key_cose = ?3,
          sign_count = ?4, key_id = ?5, nonce = ?6, secret_ciphertext = ?7
        WHERE token_hash = ?1 AND credential_id IS NULL RETURNING token_hash
      `, tokenHash, credentialId, publicKey, signCount, keyId, nonce, secretCiphertext).all()).length === 1;
    },

    /**
     * Spends the invitation, installs both factors, closes every earlier way in
     * and activates the owner, or does none of it.
     */
    completeEnrollment: ({ tokenHash, invitationHash, step, now }) => atomically(async sql => {
      await exactlyOne(sql(`INSERT INTO liora_owner_invitations(invitation_hash, consumed_at)
        VALUES(?1, ?2) ON CONFLICT DO NOTHING RETURNING invitation_hash`, invitationHash, now));
      await sql("UPDATE liora_sessions SET revoked_at = GREATEST(?1, issued_at) WHERE revoked_at IS NULL", now).all();
      await sql("UPDATE liora_passkeys SET revoked_at = GREATEST(?1, created_at) WHERE revoked_at IS NULL", now).all();
      await sql("DELETE FROM liora_owner_continuations").all();
      await sql("DELETE FROM liora_totp WHERE owner_id = ?1", 1).all();
      await exactlyOne(sql(`
        INSERT INTO liora_passkeys(credential_id, owner_id, public_key_cose, sign_count, created_at)
        SELECT credential_id, 1, public_key_cose, sign_count, ?3 FROM liora_owner_enrollments
        WHERE token_hash = ?1 AND invitation_hash = ?2 AND credential_id IS NOT NULL AND expires_at > ?3
        ON CONFLICT DO NOTHING RETURNING credential_id`, tokenHash, invitationHash, now));
      await exactlyOne(sql(`
        INSERT INTO liora_totp(owner_id, key_id, nonce, secret_ciphertext, enrolled_at, last_accepted_step)
        SELECT 1, key_id, nonce, secret_ciphertext, ?2, ?3 FROM liora_owner_enrollments
        WHERE token_hash = ?1 RETURNING owner_id`, tokenHash, now, step));
      await exactlyOne(sql(`UPDATE liora_owner SET status = 'active'
        WHERE id = ?1 AND status <> 'disabled' RETURNING id`, 1));
      await sql("DELETE FROM liora_owner_enrollments WHERE token_hash = ?1", tokenHash).all();
    }),

    addChallenge: challenge => db.transaction(async tx => {
      const sql = on(tx);
      await pruneChallenges(sql, challenge.createdAt);
      await insertChallenge(sql, challenge);
    }),

    findPasskey: credentialId => run(`
      SELECT p.credential_id, p.public_key_cose, p.sign_count, o.user_handle
      FROM liora_passkeys p JOIN liora_owner o ON o.id = p.owner_id
      WHERE p.credential_id = ?1 AND p.revoked_at IS NULL AND o.status = 'active'
    `, credentialId).first(),

    /** Records the passkey's use and opens the authenticator step. */
    passkeyVerified: ({ credentialId, oldCount, newCount, continuation }) => atomically(async sql => {
      await exactlyOne(sql(`UPDATE liora_passkeys SET sign_count = ?3
        WHERE credential_id = ?1 AND sign_count = ?2 AND revoked_at IS NULL RETURNING credential_id`,
      credentialId, oldCount, newCount));
      await insertChallenge(sql, continuation);
      await sql("INSERT INTO liora_owner_continuations(challenge_hash, credential_id) VALUES(?1, ?2)",
        continuation.challengeHash, credentialId).all();
    }),

    /** The authenticator record, only while a verified passkey step is open. */
    findContinuation: (challengeHash, now) => run(`
      SELECT k.credential_id, c.created_at AS passkey_verified_at,
        t.key_id, t.nonce, t.secret_ciphertext, t.enrolled_at, t.last_accepted_step
      FROM liora_auth_challenges c
      JOIN liora_owner_continuations k ON k.challenge_hash = c.challenge_hash
      JOIN liora_passkeys p ON p.credential_id = k.credential_id AND p.revoked_at IS NULL
      JOIN liora_owner o ON o.id = c.owner_id AND o.status = 'active'
      JOIN liora_totp t ON t.owner_id = o.id AND t.revoked_at IS NULL
      WHERE c.challenge_hash = ?1 AND c.purpose = 'totp_continuation'
        AND c.consumed_at IS NULL AND c.created_at <= ?2 AND c.expires_at > ?2
    `, challengeHash, now).first(),

    /** Spends the code and the passkey step, and issues the session, together. */
    openSession: ({ tokenHash, challengeHash, found, step, now }) => atomically(async sql => {
      await exactlyOne(sql(CONSUME_TOTP_SQL, step, found.key_id, found.nonce,
        found.secret_ciphertext, Number(found.enrolled_at), now));
      await exactlyOne(consumeChallenge(sql, challengeHash, "totp_continuation", now));
      await sql("DELETE FROM liora_sessions WHERE expires_at <= ?1", now - DAY_MS).all();
      await sql(`INSERT INTO liora_sessions(token_hash, owner_id, credential_id,
          passkey_verified_at, totp_verified_at, issued_at, expires_at)
        VALUES(?1, 1, ?2, ?3, ?4, ?4, ?5)`,
      tokenHash, found.credential_id, Number(found.passkey_verified_at), now, now + SESSION_LIFETIME_MS).all();
    }),

    async sessionExpiry(tokenHash) {
      return Number((await run("SELECT expires_at FROM liora_sessions WHERE token_hash = ?1", tokenHash).first()).expires_at);
    },

    revokeSession: (tokenHash, now) => run(`UPDATE liora_sessions SET revoked_at = GREATEST(?2, issued_at)
      WHERE token_hash = ?1 AND revoked_at IS NULL`, tokenHash, now).all()
  };
}
