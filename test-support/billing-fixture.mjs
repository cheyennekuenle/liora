/** Local stand-ins: SQLite behind the D1 interface, and an in-memory Stripe. */
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createBillingWorker } from "../src/billing/worker.mjs";
import { createSessionToken, hashSessionToken, SESSION_COOKIE_NAME } from "../src/security/session-token.mjs";

export const ORIGIN = "https://liora.invalid";
export const NOW = Date.UTC(2027, 0, 15);
export const DAY = 86400000;
export const PLANS = {
  celestial_month: ["price_CelestialMonth", "plink_CelestialMonth", 30],
  celestial_year: ["price_CelestialYear", "plink_CelestialYear", 365],
  infinity_month: ["price_InfinityMonth", "plink_InfinityMonth", 30],
  infinity_year: ["price_InfinityYear", "plink_InfinityYear", 365]
};
const seconds = ms => Math.floor(ms / 1000);

export function createDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const name of ["0001_auth_foundation", "0002_auth_protection", "0003_billing"]) {
    sqlite.exec(readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8"));
  }
  const statement = (sql, params = []) => ({
    bind: (...values) => statement(sql, values),
    execute: () => ({ results: sqlite.prepare(sql).all(...params) }),
    async all() { return this.execute(); },
    async run() { return this.execute(); },
    async first() { return this.execute().results[0] ?? null; }
  });
  return {
    sqlite,
    prepare: sql => statement(sql),
    async batch(statements) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map(item => item.execute());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    }
  };
}

/** Holds Stripe's authoritative state; tests change it, then send events. */
export function createStripe() {
  const objects = new Map();
  const state = { objects, requests: [], beforeResponse: null, down: false };
  let counter = 0;
  const put = object => (objects.set(object.id, object), object);
  const all = prefix => [...objects.values()].filter(o => o.id.startsWith(prefix));

  state.fetch = async (url, init) => {
    const { pathname, searchParams: query } = new URL(url);
    const form = Object.fromEntries(new URLSearchParams(init.body ?? ""));
    state.requests.push({ method: init.method, pathname, query: Object.fromEntries(query), form, headers: init.headers });
    if (state.down) return new Response("{}", { status: 503 });
    const list = data => ({ object: "list", data });
    const path = pathname.replace("/v1/", "");
    let body;
    if (path === "checkout/sessions" && query.has("customer_details[email]")) {
      body = list(all("cs_").filter(o => o.customer_details.email === query.get("customer_details[email]") && o.status === query.get("status")));
    } else if (path === "checkout/sessions") body = list(all("cs_").filter(o => o.subscription === query.get("subscription")));
    else if (path === "invoices") {
      body = list(all("in_").filter(o => o.parent.subscription_details.subscription === query.get("subscription") &&
        (!query.has("status") || o.status === query.get("status"))).reverse());
    } else if (path === "invoice_payments" && query.has("invoice")) {
      body = list(all("inpay_").filter(o => o.invoice === query.get("invoice")));
    } else if (path === "charges") {
      body = list(all("ch_").filter(o => o.payment_intent === query.get("payment_intent")));
    } else if (path === "invoice_payments") {
      body = list(all("inpay_").filter(o => o.payment.payment_intent === query.get("payment[payment_intent]")));
    } else if (path === "billing_portal/sessions") body = { url: "https://billing.stripe.com/p/session/test" };
    else body = objects.get(path.split("/").at(-1));
    // Copy now: a slow response must carry the state at read time.
    const text = JSON.stringify(body ?? {});
    await state.beforeResponse?.(pathname);
    return new Response(text, { status: body ? 200 : 404 });
  };

  state.invoice = (subscription, plan, { status = "paid", start = NOW, created = start, amount = 999 } = {}) => {
    const id = ++counter;
    const [price, , days] = PLANS[plan];
    const invoice = put({
      id: `in_${id}`, object: "invoice", status, livemode: false, created: seconds(created), total: amount, currency: "cad",
      hosted_invoice_url: `https://invoice.stripe.com/i/${id}`,
      parent: { type: "subscription_details", subscription_details: { subscription: subscription.id } },
      lines: { data: [{
        amount, period: { start: seconds(start), end: seconds(start + days * DAY) },
        pricing: { price_details: { price } },
        parent: { type: "subscription_item_details", subscription_item_details: { subscription: subscription.id, proration: false } }
      }] }
    });
    const charge = put({ id: `ch_${id}`, payment_intent: `pi_${id}`, refunded: false, amount, amount_refunded: 0, livemode: false });
    put({ id: `inpay_${id}`, invoice: invoice.id, payment: { type: "payment_intent", payment_intent: `pi_${id}` } });
    return { invoice, charge };
  };

  state.purchase = (plan, { email = "buyer@example.com", link = PLANS[plan][1], price = PLANS[plan][0], paid = true, status = "active" } = {}) => {
    const id = ++counter;
    const subscription = put({
      id: `sub_${id}`, object: "subscription", status, livemode: false, customer: `cus_${id}`,
      cancel_at_period_end: false, cancel_at: null,
      items: { data: [{ price: { id: price }, current_period_end: seconds(NOW + PLANS[plan][2] * DAY) }] }
    });
    const session = put({
      id: `cs_test_${id}`, object: "checkout.session", mode: "subscription", status: "complete", livemode: false,
      subscription: subscription.id, customer: subscription.customer, payment_link: link,
      payment_status: paid ? "paid" : "unpaid", customer_details: { email }
    });
    return { subscription, session, ...state.invoice(subscription, plan, { status: paid ? "paid" : "open" }) };
  };
  return state;
}

export function createWorld({ sendFails = false } = {}) {
  const db = createDatabase();
  const stripe = createStripe();
  const world = { db, stripe, now: NOW, emails: [], logs: [], pending: [] };
  world.env = {
    LIORA_DB: db,
    LIORA_PUBLIC_URL: ORIGIN,
    LIORA_STRIPE_SECRET_KEY: `rk_test_${randomBytes(12).toString("hex")}`,
    LIORA_STRIPE_WEBHOOK_SECRET: `whsec_${randomBytes(16).toString("hex")}`
  };
  for (const [plan, name] of [["celestial_month", "CELESTIAL_MONTHLY"], ["celestial_year", "CELESTIAL_ANNUAL"],
    ["infinity_month", "INFINITY_MONTHLY"], ["infinity_year", "INFINITY_ANNUAL"]]) {
    world.env[`LIORA_STRIPE_${name}_PRICE_ID`] = PLANS[plan][0];
    world.env[`LIORA_STRIPE_${name}_PAYMENT_LINK_ID`] = PLANS[plan][1];
  }
  const worker = createBillingWorker({
    // Stands in for the customer sign-in that Liora does not have yet.
    authenticateCustomer: async request => request.headers.get("x-test-account"),
    sendClaimCode: async message => {
      if (sendFails) throw new Error("mail down");
      world.emails.push(message);
    },
    fetch: stripe.fetch,
    now: () => world.now,
    log: (event, details) => world.logs.push({ event, ...details })
  });
  world.worker = worker;
  world.ctx = { waitUntil: promise => world.pending.push(promise) };

  let events = 0;
  world.event = (type, object, extra = {}) =>
    ({ id: `evt_${++events}`, object: "event", type, livemode: false, data: { object: structuredClone(object) }, ...extra });
  world.sign = (body, { secret = world.env.LIORA_STRIPE_WEBHOOK_SECRET, at = world.now } = {}) =>
    `t=${seconds(at)},v1=${createHmac("sha256", secret).update(`${seconds(at)}.${body}`).digest("hex")}`;
  world.deliver = (event, { body = JSON.stringify(event), signature = world.sign(body) } = {}) =>
    worker.fetch(new Request(`${ORIGIN}/api/billing/stripe/webhook`, {
      method: "POST", body, headers: signature === null ? {} : { "Stripe-Signature": signature }
    }), world.env, world.ctx);
  world.send = async (type, object) => {
    const response = await world.deliver(world.event(type, object));
    if (response.status !== 200) throw new Error(`${type} answered ${response.status}`);
  };

  world.api = async (method, path, { account, body, cookie, origin = ORIGIN } = {}) => {
    const headers = { ...(account && { "x-test-account": account }), ...(cookie && { Cookie: cookie }) };
    if (method === "POST") Object.assign(headers, { "Content-Type": "application/json", Origin: origin });
    const response = await worker.fetch(new Request(`${ORIGIN}/api/billing${path}`, {
      method, headers, body: method === "POST" ? JSON.stringify(body ?? {}) : undefined
    }), world.env, world.ctx);
    await Promise.all(world.pending.splice(0));
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text.startsWith("{") ? JSON.parse(text) : text };
  };

  /** A real session row in the existing owner tables, including both factors. */
  world.ownerCookie = async () => {
    const token = createSessionToken();
    const { sqlite } = db;
    if (!sqlite.prepare("SELECT 1 FROM liora_owner").get()) {
      sqlite.prepare("INSERT INTO liora_owner(id,user_handle,created_at) VALUES(1,?,?)").run(randomBytes(32), NOW - DAY);
      sqlite.prepare("INSERT INTO liora_passkeys(credential_id,owner_id,public_key_cose,created_at) VALUES('key',1,?,?)").run(randomBytes(8), NOW - DAY);
      sqlite.prepare("INSERT INTO liora_totp(owner_id,key_id,nonce,secret_ciphertext,enrolled_at) VALUES(1,'k',?,?,?)").run(randomBytes(12), randomBytes(36), NOW - DAY);
      sqlite.exec("UPDATE liora_owner SET status='active'");
    }
    sqlite.prepare("INSERT INTO liora_sessions(token_hash,owner_id,credential_id,passkey_verified_at,totp_verified_at,issued_at,expires_at) VALUES(?,1,'key',?,?,?,?)")
      .run(await hashSessionToken(token), world.now, world.now, world.now, world.now + 3600000);
    return `${SESSION_COOKIE_NAME}=${token}`;
  };
  world.decide = async (subscriptionId, decision = "authorize", extra = {}) =>
    world.api("POST", "/owner/decisions", { cookie: await world.ownerCookie(), body: { subscriptionId, decision, ...extra } });
  world.claim = async (account, email = "buyer@example.com") => {
    const started = await world.api("POST", "/claims", { account, body: { email } });
    const code = world.emails.at(-1)?.code;
    return started.status === 202 ? world.api("POST", "/claims/confirm", { account, body: { code } }) : started;
  };
  world.membership = async account => (await world.api("GET", "/membership", { account })).body.membership;

  /** Paid, claimed by "alice", and authorized by the owner. */
  world.member = async (plan = "celestial_month", options) => {
    const purchase = stripe.purchase(plan, options);
    await world.send("checkout.session.completed", purchase.session);
    await world.claim("alice", options?.email);
    await world.decide(purchase.subscription.id);
    return purchase;
  };
  return world;
}
