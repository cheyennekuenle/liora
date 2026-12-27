/** Customer account SQL. Each multi-step rule runs in one transaction and fails closed. */
import { CLAIM_AT_REGISTRATION_SQL } from "../billing/store.mjs";
import { CHALLENGE_LIFETIME_MS } from "../security/webauthn-challenge.mjs";

export const CODE_LIFETIME_MS = 900000;
export const SIGNUP_LIFETIME_MS = 1800000;
export const SESSION_LIFETIME_MS = 43200000;
export const NEW_KEYS_LIFETIME_MS = 86400000;
const HOUR_MS = 3600000;
const DAY_MS = 86400000;
const ATTEMPTS = 5;
const EMAILS_PER_ADDRESS = 5;
const EMAILS_PER_HOUR = 200;

/** Thrown inside a transaction to undo it. Never reaches the visitor. */
class Refused extends Error {}
const exactlyOne = rows => { if (rows.length !== 1) throw new Refused(); };

export function createMemberStore(db) {
  const { sql } = db;

  /** True only when every step held. Real database errors still propagate. */
  async function atomically(subject, work) {
    try {
      await db.transaction(subject, work);
      return true;
    } catch (error) {
      if (error instanceof Refused) return false;
      throw error;
    }
  }

  return {
    /** Hourly limits, per address and for the whole site. False means limited. No codeHash: no code will match. */
    async reserveSignup({ tokenHash, accountId, userHandle, emailLookup, email, codeHash, now }) {
      return db.transaction("signups", async tx => {
        await tx("DELETE FROM liora_member_signups WHERE created_at <= ?1", now - DAY_MS);
        return (await tx(`
          INSERT INTO liora_member_signups(token_hash, account_id, user_handle, email_lookup,
            email_nonce, email_ciphertext, created_at, expires_at, code_hash)
          SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7 + ${SIGNUP_LIFETIME_MS}, NULLIF(?8, '')
          WHERE (SELECT COUNT(*) FROM liora_member_signups
              WHERE email_lookup = ?4 AND created_at > ?7 - ${HOUR_MS}) < ${EMAILS_PER_ADDRESS}
            AND (SELECT COUNT(*) FROM liora_member_signups
              WHERE created_at > ?7 - ${HOUR_MS}) < ${EMAILS_PER_HOUR}
          RETURNING token_hash
        `, tokenHash, accountId, userHandle, emailLookup, email.nonce, email.ciphertext, now, codeHash)).length === 1;
      });
    },

    memberByEmail: async emailLookup => (await sql(`
      SELECT account_id, user_handle, status, new_keys_until FROM liora_members WHERE email_lookup = ?1
    `, emailLookup))[0] ?? null,

    findSignup: async (tokenHash, now) => (await sql(`
      SELECT * FROM liora_member_signups WHERE token_hash = ?1 AND created_at <= ?2 AND expires_at > ?2
    `, tokenHash, now))[0] ?? null,

    /** Counts the attempt before the code is compared. Null: no try is left. */
    reserveCodeAttempt: async (tokenHash, now) => (await sql(`
      UPDATE liora_member_signups SET attempts = attempts + 1
      WHERE token_hash = ?1 AND attempts < ${ATTEMPTS} AND verified_at IS NULL
        AND created_at > ?2 - ${CODE_LIFETIME_MS}
      RETURNING code_hash
    `, tokenHash, now))[0] ?? null,

    emailVerified: async (tokenHash, now) => (await sql(`
      UPDATE liora_member_signups SET verified_at = ?2
      WHERE token_hash = ?1 AND verified_at IS NULL AND code_hash IS NOT NULL RETURNING token_hash
    `, tokenHash, now)).length === 1,

    offerPasskey: async (tokenHash, challengeHash, now) => (await sql(`
      UPDATE liora_member_signups SET challenge_hash = ?2, challenge_at = ?3
      WHERE token_hash = ?1 AND verified_at IS NOT NULL AND credential_id IS NULL RETURNING token_hash
    `, tokenHash, challengeHash, now)).length === 1,

    /** Spends the challenge, whether or not the passkey turns out to be good. */
    takePasskeyOffer: async (tokenHash, challengeHash, now) => (await sql(`
      UPDATE liora_member_signups SET challenge_hash = NULL
      WHERE token_hash = ?1 AND challenge_hash = ?2 AND challenge_at > ?3 - ${CHALLENGE_LIFETIME_MS}
        AND credential_id IS NULL RETURNING token_hash
    `, tokenHash, challengeHash, now)).length === 1,

    holdFactors: async (tokenHash, { credentialId, publicKey, signCount, totp }) => (await sql(`
      UPDATE liora_member_signups SET credential_id = ?2, public_key_cose = ?3, sign_count = ?4,
        totp_nonce = ?5, totp_ciphertext = ?6
      WHERE token_hash = ?1 AND credential_id IS NULL AND verified_at IS NOT NULL RETURNING token_hash
    `, tokenHash, credentialId, publicKey, signCount, totp.nonce, totp.ciphertext)).length === 1,

    /**
     * Creates the account, or replaces the factors of one the owner opened for
     * new keys, and signs in. All of it happens or none of it does. A new account
     * needs one of `purchases` to still be free, and takes it for good.
     */
    completeSignup: ({ signup, purchases, step, sessionHash, now }) => atomically(`email:${signup.email_lookup}`, async tx => {
      const { token_hash: token, account_id: account } = signup;
      const [existing] = await tx("SELECT account_id, status, new_keys_until FROM liora_members WHERE email_lookup = ?1 FOR UPDATE", signup.email_lookup);
      if (existing) {
        if (existing.account_id !== account || existing.status !== "active" || !(existing.new_keys_until > now)) throw new Refused();
        for (const table of ["sessions", "challenges", "passkeys", "totp"]) {
          await tx(`DELETE FROM liora_member_${table} WHERE account_id = ?1`, account);
        }
        await tx("UPDATE liora_members SET new_keys_until = NULL WHERE account_id = ?1", account);
      } else {
        exactlyOne(await tx(`
          INSERT INTO liora_members(account_id, user_handle, email_lookup, email_nonce, email_ciphertext, created_at)
          SELECT account_id, user_handle, email_lookup, email_nonce, email_ciphertext, ?2
          FROM liora_member_signups WHERE token_hash = ?1 AND verified_at IS NOT NULL
          ON CONFLICT DO NOTHING RETURNING account_id`, token, now));
        let claimed = 0;
        for (const purchase of purchases) claimed += (await tx(CLAIM_AT_REGISTRATION_SQL, purchase, account, now)).length;
        if (claimed === 0) throw new Refused();
      }
      exactlyOne(await tx(`
        INSERT INTO liora_member_passkeys(credential_id, account_id, public_key_cose, sign_count, created_at)
        SELECT credential_id, account_id, public_key_cose, sign_count, ?2 FROM liora_member_signups
        WHERE token_hash = ?1 AND credential_id IS NOT NULL
        ON CONFLICT DO NOTHING RETURNING credential_id`, token, now));
      exactlyOne(await tx(`
        INSERT INTO liora_member_totp(account_id, nonce, secret_ciphertext, last_accepted_step)
        SELECT account_id, totp_nonce, totp_ciphertext, ?2 FROM liora_member_signups
        WHERE token_hash = ?1 RETURNING account_id`, token, step));
      await tx("DELETE FROM liora_member_signups WHERE token_hash = ?1", token);
      await tx("INSERT INTO liora_member_sessions(token_hash, account_id, issued_at, expires_at) VALUES(?1, ?2, ?3, ?4)",
        sessionHash, account, now, now + SESSION_LIFETIME_MS);
    }),

    async addChallenge(challengeHash, now) {
      await sql("DELETE FROM liora_member_challenges WHERE expires_at <= ?1", now);
      await sql(`INSERT INTO liora_member_challenges(challenge_hash, purpose, created_at, expires_at)
        VALUES(?1, 'passkey_assertion', ?2, ?3)`, challengeHash, now, now + CHALLENGE_LIFETIME_MS);
    },

    takeChallenge: async (challengeHash, now) => (await sql(`
      DELETE FROM liora_member_challenges
      WHERE challenge_hash = ?1 AND purpose = 'passkey_assertion' AND expires_at > ?2 RETURNING challenge_hash
    `, challengeHash, now)).length === 1,

    findPasskey: async credentialId => (await sql(`
      SELECT p.credential_id, p.account_id, p.public_key_cose, p.sign_count, m.user_handle
      FROM liora_member_passkeys p JOIN liora_members m ON m.account_id = p.account_id
      WHERE p.credential_id = ?1 AND m.status = 'active'
    `, credentialId))[0] ?? null,

    /** Five tries in five minutes for each factor, counted before checking. */
    reserveAttempt: (accountId, purpose, now) => db.transaction(`attempts:${accountId}`, async tx => {
      await tx("DELETE FROM liora_member_attempts WHERE account_id = ?1 AND attempted_at <= ?2", accountId, now - DAY_MS);
      return (await tx(`
        INSERT INTO liora_member_attempts(account_id, purpose, attempted_at)
        SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM liora_member_attempts
          WHERE account_id = ?1 AND purpose = ?2 AND attempted_at > ?3 - 300000) < ${ATTEMPTS}
        RETURNING id
      `, accountId, purpose, now)).length === 1;
    }),

    /** Records the passkey's use and opens the authenticator step. */
    passkeyVerified: ({ passkey, newCount, stepHash, now }) => atomically(`account:${passkey.account_id}`, async tx => {
      exactlyOne(await tx(`UPDATE liora_member_passkeys SET sign_count = ?3
        WHERE credential_id = ?1 AND sign_count = ?2 RETURNING credential_id`,
      passkey.credential_id, passkey.sign_count, newCount));
      await tx(`INSERT INTO liora_member_challenges(challenge_hash, purpose, account_id, created_at, expires_at)
        VALUES(?1, 'totp_continuation', ?2, ?3, ?4)`, stepHash, passkey.account_id, now, now + CHALLENGE_LIFETIME_MS);
    }),

    findStep: async (stepHash, now) => (await sql(`
      SELECT m.account_id, t.nonce, t.secret_ciphertext, t.last_accepted_step
      FROM liora_member_challenges c
      JOIN liora_members m ON m.account_id = c.account_id AND m.status = 'active'
      JOIN liora_member_totp t ON t.account_id = m.account_id
      WHERE c.challenge_hash = ?1 AND c.purpose = 'totp_continuation' AND c.expires_at > ?2
    `, stepHash, now))[0] ?? null,

    /** Spends the code and the passkey step, and issues the session, together. */
    openSession: ({ found, step, stepHash, sessionHash, now }) => atomically(`account:${found.account_id}`, async tx => {
      exactlyOne(await tx(`UPDATE liora_member_totp SET last_accepted_step = ?2
        WHERE account_id = ?1 AND last_accepted_step < ?2 AND secret_ciphertext = ?3 RETURNING account_id`,
      found.account_id, step, found.secret_ciphertext));
      exactlyOne(await tx("DELETE FROM liora_member_challenges WHERE challenge_hash = ?1 AND expires_at > ?2 RETURNING challenge_hash", stepHash, now));
      await tx("DELETE FROM liora_member_sessions WHERE expires_at <= ?1", now);
      await tx("INSERT INTO liora_member_sessions(token_hash, account_id, issued_at, expires_at) VALUES(?1, ?2, ?3, ?4)",
        sessionHash, found.account_id, now, now + SESSION_LIFETIME_MS);
    }),

    /** Checked on every request, so suspending a customer takes effect at once. */
    findSession: async (sessionHash, now) => (await sql(`
      SELECT s.account_id, s.expires_at, m.email_nonce, m.email_ciphertext
      FROM liora_member_sessions s JOIN liora_members m ON m.account_id = s.account_id
      WHERE s.token_hash = ?1 AND s.issued_at <= ?2 AND s.expires_at > ?2 AND m.status = 'active'
    `, sessionHash, now))[0] ?? null,

    endSession: sessionHash => sql("DELETE FROM liora_member_sessions WHERE token_hash = ?1", sessionHash),

    /* The owner's view of customers */
    listMembers: () => sql(`
      SELECT m.account_id, m.email_nonce, m.email_ciphertext, m.status, m.new_keys_until, m.created_at,
        (SELECT MAX(s.issued_at) FROM liora_member_sessions s WHERE s.account_id = m.account_id) AS signed_in_at,
        (SELECT MAX(r.updated_at) FROM liora_vault_records r WHERE r.vault_id = 'member:' || m.account_id) AS saved_at
      FROM liora_members m ORDER BY m.created_at DESC LIMIT 500
    `),

    /** Suspending also signs the customer out everywhere. Nothing is deleted. */
    setStatus: (accountId, status) => atomically(`account:${accountId}`, async tx => {
      exactlyOne(await tx("UPDATE liora_members SET status = ?2, new_keys_until = NULL WHERE account_id = ?1 RETURNING account_id", accountId, status));
      if (status === "suspended") for (const table of ["sessions", "challenges"]) await tx(`DELETE FROM liora_member_${table} WHERE account_id = ?1`, accountId);
    }),
    signOutEverywhere: accountId => atomically(`account:${accountId}`, async tx => {
      exactlyOne(await tx("SELECT account_id FROM liora_members WHERE account_id = ?1", accountId));
      for (const table of ["sessions", "challenges"]) await tx(`DELETE FROM liora_member_${table} WHERE account_id = ?1`, accountId);
    }),
    allowNewKeys: async (accountId, now) => (await sql(`
      UPDATE liora_members SET new_keys_until = ?2 WHERE account_id = ?1 AND status = 'active' RETURNING account_id
    `, accountId, now + NEW_KEYS_LIFETIME_MS)).length === 1
  };
}
