/** Liora billing SQL for Cloudflare D1. Every multi-step rule is atomic. */
const LEASE_MS = 60000;
const HOUR_MS = 3600000;
const CODES_PER_HOUR = 5;

// Take the event if it is new, previously failed, or its worker died.
export const TAKE_EVENT_SQL = `
INSERT INTO liora_billing_events(event_id, type, state, received_at, lease_expires_at)
VALUES(?1, ?2, 'processing', ?3, ?3 + ?4)
ON CONFLICT(event_id) DO UPDATE SET
  state = 'processing', attempt = attempt + 1, lease_expires_at = ?3 + ?4, finished_at = NULL
WHERE state = 'failed' OR (state = 'processing' AND lease_expires_at <= ?3)
RETURNING attempt
`;

/**
 * Connects one purchase to the account being created with its email address. Run
 * inside that account's own transaction. No row returned: someone already has it.
 */
export const CLAIM_AT_REGISTRATION_SQL = `
INSERT INTO liora_billing_claims(subscription_id, account_id, claimed_at)
SELECT subscription_id, ?2, ?3 FROM liora_billing_subscriptions
WHERE subscription_id = ?1 AND paid_through > ?3
ON CONFLICT(subscription_id) DO NOTHING
RETURNING subscription_id
`;

const MEMBERSHIP_COLUMNS = `
  s.subscription_id, s.customer_id, s.purchase_email, s.tier, s.billing_interval, s.status,
  s.paid_through, s.cancel_at, s.updated_at,
  EXISTS(SELECT 1 FROM liora_billing_authorizations a
    WHERE a.subscription_id = s.subscription_id AND a.decision = 'authorized') AS authorized,
  (SELECT group_concat(DISTINCT b.reason) FROM liora_billing_blocks b
    WHERE b.subscription_id = s.subscription_id AND b.cleared_at IS NULL) AS blocks`;

export function createBillingStore(db) {
  const run = (sql, ...params) => db.prepare(sql).bind(...params);

  return {
    /** Returns an attempt number, "done" for a duplicate, or "busy". */
    async takeEvent(eventId, type, now) {
      const row = await run(TAKE_EVENT_SQL, eventId, type, now, LEASE_MS).first();
      if (row) return row.attempt;
      const existing = await run("SELECT state FROM liora_billing_events WHERE event_id = ?1", eventId).first();
      return existing?.state === "processed" || existing?.state === "ignored" ? "done" : "busy";
    },

    /** The attempt number stops an expired worker overwriting its successor. */
    finishEvent: (eventId, attempt, state, now) => run(`
      UPDATE liora_billing_events SET state = ?3, finished_at = max(?4, received_at)
      WHERE event_id = ?1 AND attempt = ?2 AND state = 'processing'
    `, eventId, attempt, state, now).run(),

    getOrigin: subscriptionId => run(`
      SELECT customer_id AS customerId, checkout_session_id AS sessionId,
        payment_link_id AS paymentLinkId, purchase_email AS email
      FROM liora_billing_subscriptions WHERE subscription_id = ?1
    `, subscriptionId).first(),

    /** Number this read of Stripe before it starts. */
    async beginSync(subscriptionId) {
      const row = await run(`
        INSERT INTO liora_billing_sync(subscription_id, started) VALUES(?1, 1)
        ON CONFLICT(subscription_id) DO UPDATE SET started = started + 1
        RETURNING started
      `, subscriptionId).first();
      return row.started;
    },

    /** False when a read that started later has already been stored. */
    async applySnapshot(generation, origin, s, now) {
      const results = await db.batch([
        run(`UPDATE liora_billing_sync SET applied = ?2
          WHERE subscription_id = ?1 AND applied < ?2 RETURNING applied`, s.subscriptionId, generation),
        run(`
          INSERT INTO liora_billing_subscriptions(subscription_id, customer_id, checkout_session_id,
            payment_link_id, purchase_email, tier, billing_interval, status, paid_through, cancel_at,
            created_at, updated_at)
          SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11
          WHERE (SELECT applied FROM liora_billing_sync WHERE subscription_id = ?1) = ?12
          ON CONFLICT(subscription_id) DO UPDATE SET
            tier = excluded.tier, billing_interval = excluded.billing_interval,
            status = excluded.status, paid_through = excluded.paid_through,
            cancel_at = excluded.cancel_at, updated_at = max(excluded.updated_at, created_at)
        `, s.subscriptionId, origin.customerId, origin.sessionId, origin.paymentLinkId, origin.email,
        s.tier, s.interval, s.status, s.paidThrough, s.cancelAt, now, generation)
      ]);
      return results[0].results.length === 1;
    },

    /** Keyed by charge, so a redelivery cannot undo the owner's later decision. */
    addBlock: (subscriptionId, chargeId, reason, now) => run(`
      INSERT INTO liora_billing_blocks(charge_id, reason, subscription_id, created_at)
      VALUES(?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING
    `, chargeId, reason, subscriptionId, now).run(),

    membershipsFor: async accountId => (await run(`
      SELECT ${MEMBERSHIP_COLUMNS}
      FROM liora_billing_claims c JOIN liora_billing_subscriptions s USING (subscription_id)
      WHERE c.account_id = ?1 ORDER BY c.claimed_at DESC
    `, accountId).all()).results,

    /** Reserves a code within both hourly limits. False means limited. */
    async createClaimCode({ codeId, accountId, email, codeHash, now, lifetimeMs }) {
      const row = await run(`
        INSERT INTO liora_billing_claim_codes(code_id, account_id, email, code_hash, created_at, expires_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?5 + ?6
        WHERE (SELECT COUNT(*) FROM liora_billing_claim_codes
               WHERE account_id = ?2 AND created_at > ?5 - ${HOUR_MS}) < ${CODES_PER_HOUR}
          AND (SELECT COUNT(*) FROM liora_billing_claim_codes
               WHERE email = ?3 AND created_at > ?5 - ${HOUR_MS}) < ${CODES_PER_HOUR}
        RETURNING code_id
      `, codeId, accountId, email, codeHash, now, lifetimeMs).first();
      return row !== null;
    },

    /** Purchases made with this address that no account has yet. */
    unclaimedFor: async email => (await run(`
      SELECT ${MEMBERSHIP_COLUMNS}
      FROM liora_billing_subscriptions s
      WHERE s.purchase_email = ?1
        AND NOT EXISTS (SELECT 1 FROM liora_billing_claims c WHERE c.subscription_id = s.subscription_id)
      ORDER BY s.subscription_id
    `, email).all()).results,

    hasClaimable: async email => (await run(`
      SELECT 1 AS found FROM liora_billing_subscriptions s
      WHERE purchase_email = ?1 AND paid_through IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM liora_billing_claims c WHERE c.subscription_id = s.subscription_id)
      LIMIT 1
    `, email).first()) !== null,

    /** Counts the attempt before the code is compared. */
    reserveCodeAttempt: (accountId, now) => run(`
      UPDATE liora_billing_claim_codes SET attempts = attempts + 1
      WHERE code_id = (SELECT code_id FROM liora_billing_claim_codes
                       WHERE account_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1)
        AND attempts < 5 AND consumed_at IS NULL AND expires_at > ?2
      RETURNING code_id AS codeId, code_hash AS codeHash
    `, accountId, now).first(),

    /** Spends the code and attaches its purchases in one transaction. */
    async claimWithCode(codeId, now) {
      const [claimed] = await db.batch([
        run(`
          INSERT INTO liora_billing_claims(subscription_id, account_id, claimed_at)
          SELECT s.subscription_id, k.account_id, ?2
          FROM liora_billing_claim_codes k
          JOIN liora_billing_subscriptions s ON s.purchase_email = k.email
          WHERE k.code_id = ?1 AND k.consumed_at IS NULL AND k.expires_at > ?2
            AND s.paid_through IS NOT NULL
          ON CONFLICT(subscription_id) DO NOTHING
          RETURNING subscription_id
        `, codeId, now),
        run(`UPDATE liora_billing_claim_codes SET consumed_at = ?2
          WHERE code_id = ?1 AND consumed_at IS NULL AND expires_at > ?2`, codeId, now)
      ]);
      return claimed.results.length;
    },

    purchases: async () => (await run(`
      SELECT ${MEMBERSHIP_COLUMNS},
        EXISTS(SELECT 1 FROM liora_billing_claims c WHERE c.subscription_id = s.subscription_id) AS claimed
      FROM liora_billing_subscriptions s
      WHERE s.paid_through IS NOT NULL
      ORDER BY authorized, s.created_at DESC LIMIT 200
    `).all()).results,

    /** Authorizing needs a payment, and an explicit override of any block. */
    async authorize(subscriptionId, restore, now) {
      const results = await db.batch([
        run(`UPDATE liora_billing_blocks SET cleared_at = max(?2, created_at)
          WHERE subscription_id = ?1 AND cleared_at IS NULL AND ?3 = 1
            AND EXISTS (SELECT 1 FROM liora_billing_subscriptions
              WHERE subscription_id = ?1 AND paid_through IS NOT NULL)`, subscriptionId, now, restore ? 1 : 0),
        run(`
          INSERT INTO liora_billing_authorizations(subscription_id, decision, decided_at)
          SELECT subscription_id, 'authorized', ?2 FROM liora_billing_subscriptions s
          WHERE subscription_id = ?1 AND paid_through IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM liora_billing_blocks b
              WHERE b.subscription_id = s.subscription_id AND b.cleared_at IS NULL)
          ON CONFLICT(subscription_id) DO UPDATE SET decision = 'authorized', decided_at = ?2
          RETURNING subscription_id
        `, subscriptionId, now)
      ]);
      return results[1].results.length === 1;
    },

    async revoke(subscriptionId, now) {
      return (await run(`
        INSERT INTO liora_billing_authorizations(subscription_id, decision, decided_at)
        SELECT subscription_id, 'revoked', ?2 FROM liora_billing_subscriptions WHERE subscription_id = ?1
        ON CONFLICT(subscription_id) DO UPDATE SET decision = 'revoked', decided_at = ?2
        RETURNING subscription_id
      `, subscriptionId, now).first()) !== null;
    }
  };
}
