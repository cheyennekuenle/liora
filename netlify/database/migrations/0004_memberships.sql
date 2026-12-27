-- Liora memberships for Netlify Database (Postgres).
-- A faithful port of migrations/0003_billing.sql: same tables, limits and guards.
-- The original is unchanged. Nothing is seeded and no card data is ever stored.

CREATE TABLE liora_billing_events (
  event_id TEXT PRIMARY KEY CHECK (length(event_id) BETWEEN 5 AND 255),
  type TEXT NOT NULL CHECK (length(type) BETWEEN 1 AND 100),
  state TEXT NOT NULL CHECK (state IN ('processing', 'processed', 'ignored', 'failed')),
  attempt INTEGER NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  received_at BIGINT NOT NULL CHECK (received_at >= 0),
  lease_expires_at BIGINT NOT NULL CHECK (lease_expires_at >= received_at),
  finished_at BIGINT CHECK (finished_at IS NULL OR finished_at >= received_at)
);

CREATE TABLE liora_billing_sync (
  subscription_id TEXT PRIMARY KEY,
  started BIGINT NOT NULL DEFAULT 0 CHECK (started >= 0),
  applied BIGINT NOT NULL DEFAULT 0 CHECK (applied >= 0 AND applied <= started)
);

CREATE TABLE liora_billing_subscriptions (
  subscription_id TEXT PRIMARY KEY CHECK (starts_with(subscription_id, 'sub_')),
  customer_id TEXT NOT NULL CHECK (starts_with(customer_id, 'cus_')),
  checkout_session_id TEXT NOT NULL UNIQUE CHECK (starts_with(checkout_session_id, 'cs_')),
  payment_link_id TEXT NOT NULL CHECK (starts_with(payment_link_id, 'plink_')),
  purchase_email TEXT CHECK (purchase_email IS NULL OR length(purchase_email) BETWEEN 3 AND 254),
  tier TEXT CHECK (tier IS NULL OR tier IN ('celestial', 'infinity')),
  billing_interval TEXT CHECK (billing_interval IS NULL OR billing_interval IN ('month', 'year')),
  status TEXT NOT NULL CHECK (status IN ('incomplete', 'incomplete_expired', 'trialing',
    'active', 'past_due', 'canceled', 'unpaid', 'paused')),
  paid_through BIGINT CHECK (paid_through IS NULL OR paid_through >= 0),
  cancel_at BIGINT CHECK (cancel_at IS NULL OR cancel_at >= 0),
  created_at BIGINT NOT NULL CHECK (created_at >= 0),
  updated_at BIGINT NOT NULL CHECK (updated_at >= created_at),
  CHECK ((tier IS NULL) = (billing_interval IS NULL))
);

CREATE INDEX liora_billing_subscriptions_email ON liora_billing_subscriptions(purchase_email);

CREATE TABLE liora_billing_blocks (
  charge_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('refund', 'dispute')),
  subscription_id TEXT NOT NULL REFERENCES liora_billing_subscriptions(subscription_id),
  created_at BIGINT NOT NULL CHECK (created_at >= 0),
  cleared_at BIGINT CHECK (cleared_at IS NULL OR cleared_at >= created_at),
  PRIMARY KEY (charge_id, reason)
);

CREATE INDEX liora_billing_blocks_subscription ON liora_billing_blocks(subscription_id);

CREATE TABLE liora_billing_authorizations (
  subscription_id TEXT PRIMARY KEY REFERENCES liora_billing_subscriptions(subscription_id),
  decision TEXT NOT NULL CHECK (decision IN ('authorized', 'revoked')),
  decided_at BIGINT NOT NULL CHECK (decided_at >= 0)
);

CREATE TABLE liora_billing_claim_codes (
  -- SQLite gives every table a rowid, and the existing SQL orders by it.
  rowid BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  code_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 128),
  email TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  code_hash TEXT NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_at BIGINT NOT NULL CHECK (created_at >= 0),
  expires_at BIGINT NOT NULL CHECK (expires_at > created_at AND expires_at - created_at <= 600000),
  consumed_at BIGINT CHECK (consumed_at IS NULL OR
    (consumed_at >= created_at AND consumed_at < expires_at))
);

CREATE INDEX liora_billing_claim_codes_account ON liora_billing_claim_codes(account_id, created_at);
CREATE INDEX liora_billing_claim_codes_email ON liora_billing_claim_codes(email, created_at);

CREATE TABLE liora_billing_claims (
  subscription_id TEXT PRIMARY KEY REFERENCES liora_billing_subscriptions(subscription_id),
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 128),
  claimed_at BIGINT NOT NULL CHECK (claimed_at >= 0)
);

CREATE INDEX liora_billing_claims_account ON liora_billing_claims(account_id);

CREATE FUNCTION liora_billing_claim_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'subscription already claimed';
END $$;

CREATE TRIGGER liora_billing_claim_immutable
BEFORE UPDATE ON liora_billing_claims FOR EACH ROW
EXECUTE FUNCTION liora_billing_claim_immutable();

CREATE FUNCTION liora_billing_code_consumption_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'claim code already consumed';
END $$;

CREATE TRIGGER liora_billing_code_consumption_immutable
BEFORE UPDATE OF consumed_at ON liora_billing_claim_codes FOR EACH ROW
WHEN (OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at)
EXECUTE FUNCTION liora_billing_code_consumption_immutable();

CREATE FUNCTION liora_billing_origin_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'purchase origin is immutable';
END $$;

CREATE TRIGGER liora_billing_origin_immutable
BEFORE UPDATE ON liora_billing_subscriptions FOR EACH ROW
WHEN (NEW.customer_id IS DISTINCT FROM OLD.customer_id
  OR NEW.checkout_session_id IS DISTINCT FROM OLD.checkout_session_id
  OR NEW.payment_link_id IS DISTINCT FROM OLD.payment_link_id
  OR NEW.purchase_email IS DISTINCT FROM OLD.purchase_email)
EXECUTE FUNCTION liora_billing_origin_immutable();
