-- Liora Phase 3: subscription billing storage.
-- Additive only. Does not read, alter or reference any authentication table.
-- All timestamps are integer Unix milliseconds. No card data is ever stored.

-- One row per Stripe event. The primary key makes deduplication atomic.
CREATE TABLE liora_billing_events (
  event_id TEXT PRIMARY KEY NOT NULL CHECK (length(event_id) BETWEEN 5 AND 255),
  type TEXT NOT NULL CHECK (length(type) BETWEEN 1 AND 100),
  state TEXT NOT NULL CHECK (state IN ('processing', 'processed', 'ignored', 'failed')),
  attempt INTEGER NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  received_at INTEGER NOT NULL CHECK (received_at >= 0),
  lease_expires_at INTEGER NOT NULL CHECK (lease_expires_at >= received_at),
  finished_at INTEGER CHECK (finished_at IS NULL OR finished_at >= received_at)
) STRICT;

-- A snapshot is written only if no newer read of Stripe was already applied.
CREATE TABLE liora_billing_sync (
  subscription_id TEXT PRIMARY KEY NOT NULL,
  started INTEGER NOT NULL DEFAULT 0 CHECK (started >= 0),
  applied INTEGER NOT NULL DEFAULT 0 CHECK (applied >= 0 AND applied <= started)
) STRICT;

CREATE TABLE liora_billing_subscriptions (
  subscription_id TEXT PRIMARY KEY NOT NULL CHECK (subscription_id GLOB 'sub_*'),
  customer_id TEXT NOT NULL CHECK (customer_id GLOB 'cus_*'),
  checkout_session_id TEXT NOT NULL UNIQUE CHECK (checkout_session_id GLOB 'cs_*'),
  payment_link_id TEXT NOT NULL CHECK (payment_link_id GLOB 'plink_*'),
  purchase_email TEXT CHECK (purchase_email IS NULL OR length(purchase_email) BETWEEN 3 AND 254),
  -- NULL tier: the subscription is on a price Liora has not approved.
  tier TEXT CHECK (tier IS NULL OR tier IN ('celestial', 'infinity')),
  billing_interval TEXT CHECK (billing_interval IS NULL OR billing_interval IN ('month', 'year')),
  status TEXT NOT NULL CHECK (status IN ('incomplete', 'incomplete_expired', 'trialing',
    'active', 'past_due', 'canceled', 'unpaid', 'paused')),
  -- End of the latest period covered by a paid invoice. NULL: nothing paid yet.
  paid_through INTEGER CHECK (paid_through IS NULL OR paid_through >= 0),
  cancel_at INTEGER CHECK (cancel_at IS NULL OR cancel_at >= 0),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  CHECK ((tier IS NULL) = (billing_interval IS NULL))
) STRICT;

CREATE INDEX liora_billing_subscriptions_email
ON liora_billing_subscriptions(purchase_email);

-- Full refunds and disputes. An uncleared row removes access immediately.
CREATE TABLE liora_billing_blocks (
  charge_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('refund', 'dispute')),
  subscription_id TEXT NOT NULL REFERENCES liora_billing_subscriptions(subscription_id),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  cleared_at INTEGER CHECK (cleared_at IS NULL OR cleared_at >= created_at),
  PRIMARY KEY (charge_id, reason)
) STRICT;

CREATE INDEX liora_billing_blocks_subscription
ON liora_billing_blocks(subscription_id);

-- The owner's explicit decision for each paid subscription.
CREATE TABLE liora_billing_authorizations (
  subscription_id TEXT PRIMARY KEY NOT NULL
    REFERENCES liora_billing_subscriptions(subscription_id),
  decision TEXT NOT NULL CHECK (decision IN ('authorized', 'revoked')),
  decided_at INTEGER NOT NULL CHECK (decided_at >= 0)
) STRICT;

-- One-time codes proving control of the purchasing email. Only hashes are stored.
CREATE TABLE liora_billing_claim_codes (
  code_id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 128),
  email TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  code_hash TEXT NOT NULL
    CHECK (length(code_hash) = 64 AND code_hash NOT GLOB '*[^0-9a-f]*'),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  expires_at INTEGER NOT NULL
    CHECK (expires_at > created_at AND expires_at - created_at <= 600000),
  consumed_at INTEGER CHECK (consumed_at IS NULL OR
    (consumed_at >= created_at AND consumed_at < expires_at))
) STRICT;

CREATE INDEX liora_billing_claim_codes_account
ON liora_billing_claim_codes(account_id, created_at);
CREATE INDEX liora_billing_claim_codes_email
ON liora_billing_claim_codes(email, created_at);

-- The primary key means a subscription can belong to one account only.
CREATE TABLE liora_billing_claims (
  subscription_id TEXT PRIMARY KEY NOT NULL
    REFERENCES liora_billing_subscriptions(subscription_id),
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 128),
  claimed_at INTEGER NOT NULL CHECK (claimed_at >= 0)
) STRICT;

CREATE INDEX liora_billing_claims_account ON liora_billing_claims(account_id);

CREATE TRIGGER liora_billing_claim_immutable
BEFORE UPDATE ON liora_billing_claims
BEGIN
  SELECT RAISE(ABORT, 'subscription already claimed');
END;

CREATE TRIGGER liora_billing_code_consumption_immutable
BEFORE UPDATE OF consumed_at ON liora_billing_claim_codes
WHEN OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS NOT OLD.consumed_at
BEGIN
  SELECT RAISE(ABORT, 'claim code already consumed');
END;

-- What was bought, and by whom, never changes after the first record.
CREATE TRIGGER liora_billing_origin_immutable
BEFORE UPDATE ON liora_billing_subscriptions
WHEN NEW.customer_id IS NOT OLD.customer_id
  OR NEW.checkout_session_id IS NOT OLD.checkout_session_id
  OR NEW.payment_link_id IS NOT OLD.payment_link_id
  OR NEW.purchase_email IS NOT OLD.purchase_email
BEGIN
  SELECT RAISE(ABORT, 'purchase origin is immutable');
END;
