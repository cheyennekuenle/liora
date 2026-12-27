// The existing billing Worker, unchanged, on Netlify's Postgres with real customer sessions.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadBillingEnv } from "../src/members/billing.mjs";
import { DAY } from "../test-support/billing-fixture.mjs";
import { createSite, NOW } from "../test-support/member-fixture.mjs";

const rows = async (site, table) => (await site.pg.query(`SELECT * FROM liora_billing_${table}`)).rows;
const membership = async person => (await person.browser.get("/api/billing/membership")).body.membership;
const access = async person => (await person.browser.get("/api/vault/member")).status;

test("only a paid, claimed and approved purchase opens My Universe", async () => {
  const site = await createSite(), ada = await site.earlyAccount("ada@example.com");
  assert.equal(await access(ada), 403); assert.equal((await ada.browser.get("/members/universe/")).headers.get("location"), "/pricing");
  const { session, subscription } = site.stripe.purchase("infinity_year", { email: "ada@example.com" });
  assert.equal((await site.hook("checkout.session.completed", session)).status, 200);
  assert.equal(await access(ada), 403);
  assert.deepEqual((await site.claim(ada)).body, { claimed: 1 });
  assert.equal((await membership(ada)).state, "awaiting_approval"); assert.equal(await access(ada), 403);
  assert.equal((await site.decide(subscription.id)).status, 200);
  const open = await membership(ada); assert.deepEqual([open.tier, open.interval, open.state, open.hasAccess, open.paidThrough], ["infinity", "year", "active", true, NOW + (Date.UTC(2027, 0, 15) - NOW) + 365 * DAY]);
  assert.equal(await access(ada), 200); assert.equal((await ada.browser.get("/members/universe/")).status, 200);
  assert.equal((await ada.browser.get("/api/members/status")).body.membership.hasAccess, true);
});

test("access closes at once when approval is removed, money is returned, or time runs out", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), { subscription, charge } = ada.purchase;
  assert.equal(await access(ada), 200);
  await site.decide(subscription.id, "revoke"); assert.equal(await access(ada), 403);
  await site.decide(subscription.id); assert.equal(await access(ada), 200);
  charge.refunded = true; assert.equal((await site.hook("charge.refunded", charge)).status, 200);
  assert.deepEqual([(await membership(ada)).state, await access(ada)], ["refunded", 403]);
  assert.equal((await site.decide(subscription.id)).status, 409); assert.equal((await site.decide(subscription.id, "authorize", { restore: true })).status, 200); assert.equal(await access(ada), 200);
  await site.hook("charge.dispute.created", { id: "du_1", charge: charge.id }); assert.deepEqual([(await membership(ada)).state, await access(ada)], ["disputed", 403]);
  await site.decide(subscription.id, "authorize", { restore: true });
  site.clock.now = Date.UTC(2027, 0, 15) + 30 * DAY; const back = await site.signIn(ada);
  assert.deepEqual([(await membership(back)).state, await access(back)], ["renewal_pending", 403]);
  subscription.status = "canceled"; await site.hook("customer.subscription.deleted", subscription); assert.equal((await membership(back)).state, "ended");
});

test("a purchase belongs to one account for good", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), eve = await site.earlyAccount("eve@example.com");
  const taken = await site.claim(eve, "ada@example.com"); assert.equal(taken.status, 400);
  assert.equal(await membership(eve), null); assert.equal(await access(eve), 403); assert.equal(await access(ada), 200);
  await assert.rejects(site.pg.query("UPDATE liora_billing_claims SET account_id = 'eve'"), /already claimed/u);
  await assert.rejects(site.pg.query("UPDATE liora_billing_subscriptions SET purchase_email = 'e@example.com'"), /immutable/u);
});

test("claim codes: five tries, five an hour, and only the buyer's inbox", async () => {
  const site = await createSite(), ada = await site.earlyAccount("ada@example.com"), { session } = site.stripe.purchase("celestial_month", { email: "work@example.com" });
  await site.hook("checkout.session.completed", session); const sent = site.letters.length;
  assert.equal((await ada.browser.post("/api/billing/claims", { email: "nobody@example.com" })).status, 202); assert.equal(site.letters.length, sent);
  assert.equal((await ada.browser.post("/api/billing/claims", { email: "work@example.com" })).status, 202); assert.equal(site.letters.at(-1).to[0].email, "work@example.com");
  const code = /code is (\w{10})/u.exec(site.letters.at(-1).textContent)[1], confirm = c => ada.browser.post("/api/billing/claims/confirm", { code: c });
  for (let i = 0; i < 5; i += 1) assert.equal((await confirm("WRONG00000")).status, 400); assert.equal((await confirm(code)).status, 400);
  const more = await Promise.all(Array.from({ length: 6 }, () => ada.browser.post("/api/billing/claims", { email: "work@example.com" }))); assert.deepEqual(more.map(r => r.status).sort(), [202, 202, 202, 429, 429, 429]);
});

test("events are verified, handled once, retried after an outage, and never overtaken by older news", async () => {
  const site = await createSite(), { session, subscription, invoice } = site.stripe.purchase("celestial_month", { paid: false });
  site.stripe.down = true; assert.equal((await site.hook("checkout.session.completed", session)).status, 500);
  assert.equal((await rows(site, "events"))[0].state, "failed"); site.stripe.down = false;
  assert.equal((await site.hook("checkout.session.completed", session)).status, 200); assert.equal((await rows(site, "subscriptions"))[0].paid_through, null);
  assert.equal((await site.decide(subscription.id)).status, 409);
  const forged = await site.browser().post("/api/billing/stripe/webhook", { id: "evt_x", type: "invoice.paid", data: { object: {} } }, { "Stripe-Signature": "t=1,v1=00" }); assert.equal(forged.status, 400);
  invoice.status = "paid"; await site.hook("invoice.paid", invoice); assert.ok((await rows(site, "subscriptions"))[0].paid_through > NOW);
  assert.equal((await rows(site, "sync"))[0].started, (await rows(site, "sync"))[0].applied);
});

test("one event taken by eight workers at once runs once", async () => {
  const site = await createSite(), { createBillingStore } = await import("../src/billing/store.mjs"), { createBillingDatabase } = await import("../src/members/billing.mjs");
  const store = createBillingStore(createBillingDatabase(site.pool)), take = at => store.takeEvent("evt_same", "invoice.paid", at);
  assert.deepEqual((await Promise.all(Array.from({ length: 8 }, () => take(NOW)))).sort(), [1, ...Array(7).fill("busy")]);
  assert.equal(await take(NOW + 60000), 2); await store.finishEvent("evt_same", 1, "failed", NOW); assert.equal(await take(NOW + 60001), "busy");
  await store.finishEvent("evt_same", 2, "processed", NOW + 60002); assert.equal(await take(NOW + 900000), "done");
});

test("the billing portal uses the member's own Stripe customer", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), eve = await site.earlyAccount("eve@example.com");
  assert.equal((await ada.browser.post("/api/billing/portal", { action: "manage" })).status, 200); assert.equal(site.stripe.requests.at(-1).form.customer, ada.purchase.subscription.customer);
  assert.equal((await eve.browser.post("/api/billing/portal", { action: "manage", customer: ada.purchase.subscription.customer })).status, 404);
});

test("without Stripe, billing and every membership stay closed; the owner does not", async () => {
  const open = await createSite(), ada = await open.member("ada@example.com");
  delete open.env.LIORA_STRIPE_WEBHOOK_SECRET;
  assert.equal((await ada.browser.get("/api/billing/membership")).status, 503); assert.equal(await access(ada), 403);
  assert.equal((await ada.browser.get("/api/members/status")).body.membership, "unavailable"); assert.equal((await ada.browser.get("/members/universe/")).status, 303);
  const owner = await open.owner(); assert.equal((await owner.get("/api/vault/owner")).status, 200); assert.equal((await owner.get("/universe/")).status, 200);
});

test("live keys need the owner's launch switch, and the public IDs match the documented ones", async () => {
  const config = { live: true, rp: { origin: "https://liora.example" } }, settings = { LIORA_STRIPE_SECRET_KEY: "rk_live_0123456789", LIORA_STRIPE_WEBHOOK_SECRET: "whsec_0123456789" };
  const load = more => loadBillingEnv({ env: name => ({ ...settings, ...more })[name], config, database: () => ({}) });
  assert.equal(load({}), null); const on = load({ LIORA_STRIPE_LIVE_ENABLED: "true" }); assert.ok(on);
  const doc = await readFile(new URL("../docs/phase-3-billing.md", import.meta.url), "utf8");
  for (const [name, id] of Object.entries(on).filter(([k]) => /_ID$/u.test(k))) assert.ok(doc.includes(`| \`${name}\` | \`${id}\` |`), name);
});
