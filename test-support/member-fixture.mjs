/**
 * The whole of Liora in one place: the real APIs and pages over Postgres in
 * memory, with stand-ins only for Stripe, the email service and the passkey device.
 */
import { createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { connectBilling, createBillingDatabase } from "../src/members/billing.mjs";
import { createAdministration } from "../src/members/administration.mjs";
import { createInfinity } from "../src/infinity/entitlements.mjs";
import { createMemberDatabase } from "../src/members/database.mjs";
import { assemble } from "../src/members/netlify.mjs";
import { createMemberPages, withOwnerSaving } from "../src/members/pages.mjs";
import { createVaultWorker } from "../src/members/vault.mjs";
import { createMemberWorker } from "../src/members/worker.mjs";
import { createOwnerDatabase } from "../src/owner/database.mjs";
import { createOwnerPages } from "../src/owner/pages.mjs";
import { createSessionToken, hashSessionToken, SESSION_COOKIE_NAME } from "../src/security/session-token.mjs";
import { generateTotpCode } from "../src/security/totp.mjs";
import { createStripe, PLANS } from "./billing-fixture.mjs";
import { createPasskeyDevice, createPostgres, NOW, ORIGIN } from "./owner-fixture.mjs";

export { NOW, ORIGIN };
const ROOTS = { members: "../members/public", design: "../design-preview/public", owner: "../owner/public" };
const read = (folder, path) => readFile(new URL(ROOTS[folder] + path.replace(/^\/owner\//u, "/"), import.meta.url));
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const decode = text => Uint8Array.from([...text].map(c => ALPHABET.indexOf(c).toString(2).padStart(5, "0")).join("").match(/.{8}/gu), byte => parseInt(byte, 2));

export async function createSite({ settings = {}, deployContext = "production", pool = null } = {}) {
  pool ??= await createPostgres();
  const stripe = createStripe(), clock = { now: NOW }, logs = [], letters = [], pending = [];
  const env = {
    LIORA_DATA_KEY: randomBytes(36).toString("base64"),
    LIORA_BREVO_API_KEY: `xkeysib-${randomBytes(24).toString("hex")}`, LIORA_EMAIL_FROM: "hello@liora.example",
    LIORA_STRIPE_SECRET_KEY: `rk_test_${randomBytes(12).toString("hex")}`, LIORA_STRIPE_WEBHOOK_SECRET: `whsec_${randomBytes(16).toString("hex")}`
  };
  for (const [plan, name] of [["celestial_month", "CELESTIAL_MONTHLY"], ["celestial_year", "CELESTIAL_ANNUAL"], ["infinity_month", "INFINITY_MONTHLY"], ["infinity_year", "INFINITY_ANNUAL"]]) {
    env[`LIORA_STRIPE_${name}_PRICE_ID`] = PLANS[plan][0]; env[`LIORA_STRIPE_${name}_PAYMENT_LINK_ID`] = PLANS[plan][1];
  }
  Object.assign(env, settings);
  const site = { pool, pg: pool.pg, stripe, clock, logs, letters, env, mailDown: false };
  const memberDb = createMemberDatabase(pool), ownerDb = createOwnerDatabase(pool), billingDb = createBillingDatabase(pool);
  const send = async (url, init) => {
    if (site.mailDown) return new Response("{}", { status: 500 });
    letters.push({ url, headers: init.headers, ...JSON.parse(init.body) });
    return new Response("{}", { status: 201 });
  };
  const options = { now: () => clock.now, log: (event, details) => logs.push({ event, ...details }) };
  const members = createMemberWorker(options), vaults = createVaultWorker(options), administration = createAdministration(options);
  const infinity = createInfinity({ ...options, services: parts => parts, read: file => read("design", `/infinity/tools/${file}`) });

  site.fetch = async request => {
    const parts = await assemble({
      env: name => env[name], siteUrl: "http://liora.example", deployContext, send, askStripe: stripe.fetch,
      databases: { openDatabase: () => memberDb, ownerDatabase: () => ownerDb, billingDatabase: () => billingDb }
    });
    const waitUntil = promise => pending.push(promise), { pathname } = new URL(request.url);
    const membership = r => parts.membership(r, clock.now), memberAccess = async r => (await membership(r)).access, isOwner = r => parts.isOwner(r, clock.now);
    let response;
    if (pathname.startsWith("/infinity/")) response = await infinity(request, parts);
    else if (pathname.startsWith("/api/members/")) response = await members.fetch(request, { ...parts, waitUntil });
    else if (pathname.startsWith("/api/vault/")) response = await vaults.fetch(request, parts);
    else if (pathname.startsWith("/api/administration/")) response = await administration.fetch(request, parts);
    else if (pathname.startsWith("/api/billing/")) response = await connectBilling({ billingEnv: parts.billingEnv, store: parts.sessions(), mailer: parts.mailer, ...options, fetch: stripe.fetch }).fetch(request, { waitUntil });
    else if (/^\/(?:members|administration)(?:\/|$)/u.test(pathname)) response = await createMemberPages({ read, membership, isOwner }).fetch(request);
    else response = await withOwnerSaving(request, await createOwnerPages({ read, isOwner, memberAccess }).fetch(request));
    await Promise.all(pending.splice(0));
    return response;
  };

  /** One browser with its own cookies. */
  site.browser = () => {
    const cookies = new Map();
    const call = async (method, path, body, headers = {}) => {
      const response = await site.fetch(new Request(ORIGIN + path, {
        method, body: body && JSON.stringify(body),
        headers: { ...(body && { "Content-Type": "application/json", Origin: ORIGIN }), Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "), ...headers }
      }));
      for (const line of response.headers.getSetCookie()) { const [name, value] = line.split(";")[0].split("="); if (value) cookies.set(name, value); else cookies.delete(name); }
      const text = await response.text(), json = response.headers.get("content-type")?.startsWith("application/json");
      return { status: response.status, headers: response.headers, body: json ? JSON.parse(text) : text };
    };
    return { cookies, get: (path, headers) => call("GET", path, undefined, headers), post: (path, body = {}, headers) => call("POST", path, body, headers) };
  };

  site.lastCode = () => /\b(\d{8})\b/u.exec(letters.at(-1).textContent)[1];
  site.codeFor = secret => generateTotpCode({ secret: decode(secret), nowMs: clock.now });
  site.join = async (email, { browser = site.browser(), device = createPasskeyDevice() } = {}) => {
    const steps = [await browser.post("/api/members/join/begin", { email })];
    steps.push(await browser.post("/api/members/join/email", { code: site.lastCode() }));
    steps.push(await browser.post("/api/members/join/passkey", { credential: device.create(steps[1].body.options) }));
    const { secret } = steps[2].body;
    steps.push(await browser.post("/api/members/join/authenticator", { code: await site.codeFor(secret) }));
    clock.now += 30000;
    return { email, browser, device, secret, steps };
  };
  /** A completed checkout with this address, as Stripe reports it. */
  site.buy = async (email, plan = "celestial_month", options = {}) => {
    const purchase = stripe.purchase(plan, { email, ...options });
    await site.hook("checkout.session.completed", purchase.session);
    return purchase;
  };
  /** Pays, then joins. The purchase waits for the owner's approval. */
  site.buyAndJoin = async (email, { plan, ...options } = {}) => {
    const purchase = await site.buy(email, plan);
    return { ...await site.join(email, options), purchase };
  };
  /** An account from before payment came first: it exists, with no purchase at all. */
  site.earlyAccount = async (email, options) => {
    const person = await site.buyAndJoin(email, options), { id } = person.purchase.subscription;
    for (const table of ["claims", "sync", "subscriptions"]) await site.pg.query(`DELETE FROM liora_billing_${table} WHERE subscription_id = $1`, [id]);
    for (const object of Object.values(person.purchase)) stripe.objects.delete(object.id);
    delete person.purchase;
    return person;
  };
  site.passkeyStep = async ({ device }, browser, forge) => {
    const { body } = await browser.post("/api/members/sign-in/options");
    return browser.post("/api/members/sign-in/passkey", { credential: device.get(body.options, forge) });
  };
  site.signIn = async (person, browser = site.browser()) => {
    const first = await site.passkeyStep(person, browser), second = await browser.post("/api/members/sign-in/code", { code: await site.codeFor(person.secret) });
    clock.now += 30000;
    return { ...person, browser, first, second };
  };

  /** A signed-in owner, with the rows the existing enrollment leaves behind. */
  site.owner = async () => {
    const browser = site.browser(), token = createSessionToken(), at = clock.now, q = (sql, params) => site.pg.query(sql, params);
    if (!(await q("SELECT 1 FROM liora_owner")).rows.length) {
      await q("INSERT INTO liora_owner(id,user_handle,created_at) VALUES(1,$1,$2)", [randomBytes(32), at]);
      await q("INSERT INTO liora_passkeys(credential_id,owner_id,public_key_cose,created_at) VALUES('key',1,$1,$2)", [randomBytes(8), at]);
      await q("INSERT INTO liora_totp(owner_id,key_id,nonce,secret_ciphertext,enrolled_at) VALUES(1,'k',$1,$2,$3)", [randomBytes(12), randomBytes(36), at]);
      await q("UPDATE liora_owner SET status='active'");
    }
    await q("INSERT INTO liora_sessions(token_hash,owner_id,credential_id,passkey_verified_at,totp_verified_at,issued_at,expires_at) VALUES($1,1,'key',$2,$2,$2,$3)", [await hashSessionToken(token), at, at + 3600000]);
    browser.cookies.set(SESSION_COOKIE_NAME, token);
    return browser;
  };

  let events = 0;
  site.hook = async (type, object) => {
    const body = JSON.stringify({ id: `evt_${++events}`, object: "event", type, livemode: false, data: { object } }), t = Math.floor(clock.now / 1000);
    return site.fetch(new Request(`${ORIGIN}/api/billing/stripe/webhook`, {
      method: "POST", body, headers: { "Stripe-Signature": `t=${t},v1=${createHmac("sha256", env.LIORA_STRIPE_WEBHOOK_SECRET).update(`${t}.${body}`).digest("hex")}` }
    }));
  };
  site.decide = async (subscriptionId, decision = "authorize", extra = {}) => (await site.owner()).post("/api/billing/owner/decisions", { subscriptionId, decision, ...extra });
  site.claim = async (person, email = person.email) => {
    const started = await person.browser.post("/api/billing/claims", { email });
    if (started.status !== 202) return started;
    const code = /code is (\w{10})/u.exec(letters.at(-1)?.textContent ?? "")?.[1] ?? "NONE";
    return person.browser.post("/api/billing/claims/confirm", { code });
  };
  /** Paid, joined and approved. */
  site.member = async (email, plan = "celestial_month") => {
    const person = await site.buyAndJoin(email, { plan });
    await site.decide(person.purchase.subscription.id);
    return person;
  };
  return site;
}
