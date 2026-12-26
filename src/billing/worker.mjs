/**
 * Liora billing Worker. Isolated from src/index.mjs, which stays closed.
 *
 * Two connections are supplied by the caller, because Liora has neither yet:
 *   authenticateCustomer(request, env) -> stable account ID, or null
 *   sendClaimCode({ to, code }, env)   -> delivers the email code
 * Until they exist, customers are refused and no code can be requested.
 */
import { closedResponse } from "../security/closed-response.mjs";
import { confirmClaim, startClaim } from "./claims.mjs";
import { loadBillingConfig } from "./config.mjs";
import { readTrustedJson, reply } from "./http.mjs";
import { evaluateMembership, findMembership } from "./membership.mjs";
import { isOwnerSession } from "./owner-session.mjs";
import { createBillingStore } from "./store.mjs";
import { createStripeClient, isStripeId } from "./stripe-client.mjs";
import { handleWebhook } from "./webhook.mjs";

const BASE = "/api/billing";

function describe(membership) {
  const { row, state, hasAccess } = membership;
  return {
    tier: row.tier, interval: row.billing_interval, state, hasAccess,
    paidThrough: row.paid_through, cancelAt: row.cancel_at
  };
}

async function showMembership(accountId, { store, stripe, now }) {
  const membership = await findMembership(store, accountId, now);
  if (!membership) return reply(200, { membership: null, history: [] });

  let history = null; // null tells the page that Stripe could not be reached
  try {
    history = (await stripe.invoicesFor(membership.row.subscription_id))
      .filter(invoice => invoice.status !== "draft")
      .map(invoice => ({
        date: invoice.created * 1000, total: invoice.total, currency: invoice.currency,
        status: invoice.status, url: invoice.hosted_invoice_url ?? null
      }));
  } catch { /* The membership itself is still worth showing. */ }
  return reply(200, { membership: describe(membership), history });
}

async function openPortal(body, accountId, { store, stripe, config, now }) {
  const membership = await findMembership(store, accountId, now);
  if (!membership) return reply(404, { error: "no_membership" });

  const params = { customer: membership.row.customer_id, return_url: `${config.origin}/account` };
  if (body.action === "payment_method") {
    params["flow_data[type]"] = "payment_method_update";
  } else if (body.action === "cancel") {
    params["flow_data[type]"] = "subscription_cancel";
    params["flow_data[subscription_cancel][subscription]"] = membership.row.subscription_id;
  } else if (body.action !== "manage") {
    return reply(400, { error: "invalid_action" });
  }
  try {
    return reply(200, { url: (await stripe.portalSession(params)).url });
  } catch {
    return reply(502, { error: "stripe_unavailable" });
  }
}

async function listPurchases({ store, now }) {
  return reply(200, {
    purchases: (await store.purchases()).map(row => ({
      subscriptionId: row.subscription_id, email: row.purchase_email, tier: row.tier,
      interval: row.billing_interval, paidThrough: row.paid_through,
      state: evaluateMembership(row, now).state,
      authorized: row.authorized === 1, claimed: row.claimed === 1
    }))
  });
}

async function decide(body, { store, now }) {
  if (!isStripeId(body.subscriptionId, "sub")) return reply(400, { error: "invalid_subscription" });
  if (body.decision === "revoke") {
    return await store.revoke(body.subscriptionId, now) ? reply(200, { saved: true }) : reply(404, { error: "not_found" });
  }
  if (body.decision !== "authorize") return reply(400, { error: "invalid_decision" });
  return await store.authorize(body.subscriptionId, body.restore === true, now)
    ? reply(200, { saved: true })
    : reply(409, { error: "not_authorizable" });
}

export function createBillingWorker({
  authenticateCustomer = async () => null,
  sendClaimCode = null,
  fetch: send = (...args) => fetch(...args),
  now: clock = Date.now,
  log = (event, details) => console.error(JSON.stringify({ event, ...details }))
} = {}) {
  async function route(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const key = `${request.method} ${pathname}`;
    const config = loadBillingConfig(env);
    if (!config || !pathname.startsWith(`${BASE}/`)) return null;

    const context = {
      config, log, now: clock(),
      store: createBillingStore(env.LIORA_DB),
      stripe: createStripeClient({ secretKey: config.secretKey, fetch: send }),
      sendClaimCode: sendClaimCode && (message => sendClaimCode(message, env)),
      waitUntil: promise => ctx.waitUntil(promise)
    };

    if (key === `POST ${BASE}/stripe/webhook`) return handleWebhook(request, context);

    const owner = {
      [`GET ${BASE}/owner/purchases`]: () => listPurchases(context),
      [`POST ${BASE}/owner/decisions`]: body => decide(body, context)
    }[key];
    const customer = {
      [`GET ${BASE}/membership`]: (_, id) => showMembership(id, context),
      [`POST ${BASE}/portal`]: (body, id) => openPortal(body, id, context),
      [`POST ${BASE}/claims`]: (body, id) => startClaim(body, id, context),
      [`POST ${BASE}/claims/confirm`]: (body, id) => confirmClaim(body, id, context)
    }[key];
    if (!owner && !customer) return null;

    let accountId = null;
    if (owner) {
      if (!await isOwnerSession(request, env.LIORA_DB, context.now)) return reply(401, { error: "sign_in_required" });
    } else {
      accountId = await authenticateCustomer(request, env);
      if (typeof accountId !== "string" || accountId === "") return reply(401, { error: "sign_in_required" });
      if (key === `POST ${BASE}/claims` && !sendClaimCode) return reply(503, { error: "email_unavailable" });
    }

    let body = null;
    if (request.method === "POST") {
      body = await readTrustedJson(request, config.origin);
      if (!body) return reply(403, { error: "request_rejected" });
    }
    return (owner ?? customer)(body, accountId);
  }

  return {
    async fetch(request, env, ctx) {
      try {
        return await route(request, env, ctx) ?? closedResponse(request.method);
      } catch {
        log("billing_request_failed", {});
        return closedResponse(request.method);
      }
    }
  };
}

export default createBillingWorker();
