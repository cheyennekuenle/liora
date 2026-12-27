/**
 * Runs the existing billing Worker on Netlify, unchanged, and connects the two
 * things it was waiting for: a signed-in customer and an email sender.
 *
 * Its SQL was written for SQLite behind Cloudflare's D1 interface. This module
 * offers the same interface over Postgres. test/member-billing.test.mjs runs
 * every statement in src/billing/store.mjs through it.
 */
import { loadBillingConfig } from "../billing/config.mjs";
import { findMembership } from "../billing/membership.mjs";
import { createRegistrationGate } from "../billing/registration.mjs";
import { createBillingStore } from "../billing/store.mjs";
import { createStripeClient } from "../billing/stripe-client.mjs";
import { createBillingWorker } from "../billing/worker.mjs";
import { closedResponse } from "../security/closed-response.mjs";
import { toPostgres } from "../owner/database.mjs";
import { readRows } from "./database.mjs";
import { readMemberSession } from "./session.mjs";

// SQLite ran one write at a time, and the claim limits rely on that.
const BILLING_LOCK = "SELECT pg_advisory_xact_lock(7614022)";
const BOOLEAN = 16;

const DIALECT = [
  // Postgres will not guess which row a bare column means inside an upsert.
  [/attempt = attempt \+ 1, lease/u, "attempt = liora_billing_events.attempt + 1, lease"],
  [/WHERE state = 'failed' OR \(state = 'processing' AND lease_expires_at <=/u,
    "WHERE liora_billing_events.state = 'failed' OR (liora_billing_events.state = 'processing' AND liora_billing_events.lease_expires_at <="],
  [/started = started \+ 1/u, "started = liora_billing_sync.started + 1"],
  [/max\(excluded\.updated_at, created_at\)/u, "GREATEST(excluded.updated_at, liora_billing_subscriptions.created_at)"],
  // The same functions under their Postgres names.
  [/\bmax\((\?\d+), (\w+)\)/gu, "GREATEST($1, $2)"],
  [/group_concat\(DISTINCT b\.reason\)/u, "string_agg(DISTINCT b.reason, ',')"],
  // Unquoted aliases would lose their capital letters.
  [/ AS ([a-z]+[A-Z]\w*)/gu, ' AS "$1"']
];

function translate(sql, params) {
  let text = sql;
  for (const [from, to] of DIALECT) text = text.replace(from, to);
  // A missing value is written as NULL, which takes the type of its column.
  text = text.replace(/\?(\d+)/gu, (mark, n) => (params[n - 1] === null ? "NULL" : mark));
  const used = [...new Set([...text.matchAll(/\?(\d+)/gu)].map(match => Number(match[1])))].sort((a, b) => a - b);
  text = text.replace(/\?(\d+)/gu, (_, n) => `?${used.indexOf(Number(n)) + 1}`);
  const values = used.map(n => params[n - 1]);
  return { text: toPostgres(text, values), values };
}

/** Cloudflare D1's prepare/bind/batch over a Postgres pool. */
export function createBillingDatabase(pool) {
  async function execute(client, { sql, params }) {
    const { text, values } = translate(sql, params);
    const result = await client.query(text, values), rows = readRows(result);
    // SQLite has no true or false, and the existing code compares with 1.
    const flags = result.fields.filter(field => field.dataTypeID === BOOLEAN).map(field => field.name);
    for (const row of rows) for (const name of flags) row[name] = row[name] ? 1 : 0;
    return { results: rows };
  }
  async function batch(statements) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(BILLING_LOCK);
      const results = [];
      for (const statement of statements) results.push(await execute(client, statement));
      await client.query("COMMIT");
      return results;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  const statement = (sql, params = []) => {
    const run = async () => (/^\s*SELECT/u.test(sql) ? execute(pool, { sql, params }) : (await batch([{ sql, params }]))[0]);
    return { sql, params, bind: (...values) => statement(sql, values), run, all: run, first: async () => (await run()).results[0] ?? null };
  };
  return { prepare: sql => statement(sql), batch };
}

/**
 * Settings for the existing Worker. The live price and link IDs are public and
 * recorded in docs/phase-3-billing.md; a setting of the same name replaces one.
 */
const PUBLIC_IDS = {
  LIORA_STRIPE_CELESTIAL_MONTHLY_PRICE_ID: "price_1Uql6FGaoGnqpzwtaerZxvg9",
  LIORA_STRIPE_CELESTIAL_ANNUAL_PRICE_ID: "price_1Uql72GaoGnqpzwtJWsxDufB",
  LIORA_STRIPE_INFINITY_MONTHLY_PRICE_ID: "price_1Uql8kGaoGnqpzwtqZ2JzuFP",
  LIORA_STRIPE_INFINITY_ANNUAL_PRICE_ID: "price_1UqlD6GaoGnqpzwtKJrj2HdI",
  LIORA_STRIPE_CELESTIAL_MONTHLY_PAYMENT_LINK_ID: "plink_1UqlK9GaoGnqpzwt2zm1gyEZ",
  LIORA_STRIPE_CELESTIAL_ANNUAL_PAYMENT_LINK_ID: "plink_1UqlIaGaoGnqpzwtjgGs72o6",
  LIORA_STRIPE_INFINITY_MONTHLY_PAYMENT_LINK_ID: "plink_1UqlGYGaoGnqpzwt1ieS6Ek2",
  LIORA_STRIPE_INFINITY_ANNUAL_PAYMENT_LINK_ID: "plink_1UqlFHGaoGnqpzwte7VLSmap"
};
const SECRETS = ["LIORA_STRIPE_SECRET_KEY", "LIORA_STRIPE_WEBHOOK_SECRET", "LIORA_STRIPE_LIVE_ENABLED"];

/** Null while any part of billing is missing, which keeps every paid door closed. */
export function loadBillingEnv({ env, config, database }) {
  if (!config.live) return null;
  const settings = { LIORA_PUBLIC_URL: config.rp.origin, LIORA_DB: database() };
  for (const name of SECRETS) settings[name] = env(name);
  for (const [name, id] of Object.entries(PUBLIC_IDS)) settings[name] = env(name) ?? id;
  return loadBillingConfig(settings) && settings;
}

/** Answers with the existing membership rules, or "unavailable" without Stripe. */
export const membershipReader = billingEnv => async (accountId, now) => {
  if (!billingEnv) return "unavailable";
  const found = await findMembership(createBillingStore(billingEnv.LIORA_DB), accountId, now);
  return found && {
    state: found.state, hasAccess: found.hasAccess, tier: found.row.tier,
    paidThrough: found.row.paid_through, cancelAt: found.row.cancel_at
  };
};

/** Decides who has paid and may register, or null without Stripe, when nobody new can. */
export function registrationGate(billingEnv, send) {
  if (!billingEnv) return null;
  const config = loadBillingConfig(billingEnv);
  return createRegistrationGate({
    config, store: createBillingStore(billingEnv.LIORA_DB), stripe: createStripeClient({ secretKey: config.secretKey, fetch: send })
  });
}

/** `store` finds customer sessions; `mailer` is null while email is not connected. */
export function connectBilling({ billingEnv, store, mailer, now: clock = Date.now, ...options }) {
  if (!billingEnv) return { fetch: async request => closedResponse(request.method) };
  const worker = createBillingWorker({
    now: clock,
    authenticateCustomer: async request => (store ? (await readMemberSession(request, store, clock()))?.accountId ?? null : null),
    sendClaimCode: mailer && (message => mailer("claim", message)),
    ...options
  });
  return { fetch: (request, context) => worker.fetch(request, billingEnv, context) };
}
