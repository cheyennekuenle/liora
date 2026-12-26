import test from "node:test";
import assert from "node:assert/strict";
import { createBillingWorker } from "../src/billing/worker.mjs";
import { HANDLED_EVENTS } from "../src/billing/webhook.mjs";
import { currentTier } from "../src/billing/membership.mjs";
import { createBillingStore } from "../src/billing/store.mjs";
import { createWorld, DAY, NOW, ORIGIN, PLANS } from "../test-support/billing-fixture.mjs";

const rows = (world, table) => world.db.sqlite.prepare(`SELECT * FROM ${table}`).all();
const seconds = ms => Math.floor(ms / 1000);

test("the shipped Worker refuses every request until fully configured", async () => {
  const { env, ctx } = createWorld();
  const worker = createBillingWorker();
  const paths = ["/", "/api/billing/membership", "/api/billing/stripe/webhook", "/api/billing/owner/purchases"];
  for (const missing of Object.keys(env)) {
    for (const path of paths) {
      const response = await worker.fetch(new Request(ORIGIN + path), { ...env, [missing]: undefined }, ctx);
      assert.equal(response.status, 503, `${missing} ${path}`);
      assert.equal(await response.text(), "Liora is not yet available.\n");
    }
  }
  for (const bad of [
    { LIORA_STRIPE_CELESTIAL_ANNUAL_PRICE_ID: PLANS.celestial_month[0] },
    { LIORA_STRIPE_INFINITY_ANNUAL_PAYMENT_LINK_ID: PLANS.celestial_month[1] },
    { LIORA_PUBLIC_URL: "http://liora.invalid" }, { LIORA_PUBLIC_URL: `${ORIGIN}/` },
    { LIORA_STRIPE_SECRET_KEY: ["sk", "live", "notarealkey1234"].join("_") }
  ]) {
    const response = await worker.fetch(new Request(`${ORIGIN}/api/billing/membership`), { ...env, ...bad }, ctx);
    assert.equal(response.status, 503);
  }
});

test("by default nobody can sign in as a customer and unknown routes stay closed", async () => {
  const { env, ctx } = createWorld();
  const worker = createBillingWorker();
  const get = (path, init) => worker.fetch(new Request(ORIGIN + path, init), env, ctx);
  assert.equal((await get("/api/billing/membership", { headers: { "x-test-account": "alice" } })).status, 401);
  assert.equal((await get("/api/billing/claims", { method: "POST" })).status, 401);
  for (const path of ["/", "/api/tasks", "/api/billing/unknown", "/api/billing/stripe/webhook"]) {
    assert.equal((await get(path)).status, 503);
  }
});

for (const [plan, [price]] of Object.entries(PLANS)) {
  test(`verified ${plan} purchase gives the right tier after claim and approval`, async () => {
    const world = createWorld();
    const { subscription } = await world.member(plan);
    const [tier, interval] = plan.split("_");
    const membership = await world.membership("alice");
    assert.deepEqual([membership.tier, membership.interval, membership.state, membership.hasAccess], [tier, interval, "active", true]);
    assert.equal(membership.paidThrough, NOW + PLANS[plan][2] * DAY);
    assert.equal(await currentTier(createBillingStore(world.db), "alice", world.now), tier);
    assert.equal(subscription.items.data[0].price.id, price);
  });
}

test("payment alone, or a claim alone, never opens a membership", async () => {
  const world = createWorld();
  const { subscription, session } = world.stripe.purchase("infinity_year");
  await world.send("checkout.session.completed", session);
  assert.equal(await world.membership("alice"), null);
  assert.equal((await world.claim("alice")).status, 200);
  assert.deepEqual([(await world.membership("alice")).state, (await world.membership("alice")).hasAccess], ["awaiting_approval", false]);
  assert.equal((await world.decide(subscription.id)).status, 200);
  assert.equal((await world.membership("alice")).hasAccess, true);
  await world.decide(subscription.id, "revoke");
  assert.equal((await world.membership("alice")).hasAccess, false);
});

test("the owner can approve before the customer claims", async () => {
  const world = createWorld();
  const { subscription, session } = world.stripe.purchase("celestial_month");
  await world.send("checkout.session.completed", session);
  await world.decide(subscription.id);
  await world.claim("alice");
  assert.equal((await world.membership("alice")).hasAccess, true);
});

test("delayed payment opens only after Stripe reports the invoice paid", async () => {
  const world = createWorld();
  const { subscription, session, invoice } = world.stripe.purchase("celestial_year", { paid: false });
  await world.send("checkout.session.completed", session);
  assert.equal((await world.decide(subscription.id)).status, 409);
  assert.equal((await world.claim("alice")).status, 400);
  assert.equal(world.emails.length, 0);
  invoice.status = "paid";
  await world.send("checkout.session.async_payment_succeeded", session);
  await world.decide(subscription.id);
  await world.claim("alice");
  assert.equal((await world.membership("alice")).hasAccess, true);
});

test("failed first payment never opens a membership", async () => {
  const world = createWorld();
  const { subscription, session } = world.stripe.purchase("celestial_month", { paid: false, status: "incomplete" });
  await world.send("checkout.session.completed", session);
  subscription.status = "incomplete_expired";
  await world.send("checkout.session.async_payment_failed", session);
  assert.equal((await world.decide(subscription.id)).status, 409);
  assert.equal(rows(world, "liora_billing_subscriptions")[0].paid_through, null);
});

test("signature: forged, altered, stale, missing and re-encoded bodies are refused", async () => {
  const world = createWorld();
  const { session } = world.stripe.purchase("celestial_month");
  const event = world.event("checkout.session.completed", session);
  const body = JSON.stringify(event);
  const good = world.sign(body);
  for (const options of [
    { signature: null }, { signature: "" }, { signature: "t=1,v1=zz" },
    { signature: world.sign(body, { secret: "not-the-secret" }) },
    { signature: world.sign(body, { at: NOW - 301000 }) },
    { signature: world.sign(body, { at: NOW + 301000 }) },
    { signature: good.replace("v1=", "v0=") },
    { signature: `t=1,${good}` },
    { body: `${body} `, signature: good },
    { body: JSON.stringify(event, null, 2), signature: good }
  ]) {
    assert.equal((await world.deliver(event, options)).status, 400);
  }
  assert.equal(rows(world, "liora_billing_events").length, 0);
  assert.equal(world.stripe.requests.length, 0);
  // Stripe sends several signatures while a secret is being rolled.
  const rolled = good.replace(",v1=", `,v1=${"0".repeat(64)},v1=`);
  assert.equal((await world.deliver(event, { signature: rolled })).status, 200);
});

test("oversized bodies and live events in test mode are refused", async () => {
  const world = createWorld();
  assert.equal((await world.deliver(null, { body: "x".repeat(512 * 1024 + 1) })).status, 413);
  const { session } = world.stripe.purchase("celestial_month");
  assert.equal((await world.deliver(world.event("checkout.session.completed", session, { livemode: true }))).status, 400);
  assert.equal(rows(world, "liora_billing_events").length, 0);
});

test("a repeated event is processed once", async () => {
  const world = createWorld();
  const { session } = world.stripe.purchase("celestial_month");
  const event = world.event("checkout.session.completed", session);
  assert.equal((await world.deliver(event)).status, 200);
  const calls = world.stripe.requests.length;
  assert.equal((await world.deliver(event)).status, 200);
  assert.equal(world.stripe.requests.length, calls);
  assert.equal(rows(world, "liora_billing_events").length, 1);
});

test("copies of an event that arrive while it is running are told to retry", async () => {
  const world = createWorld();
  const { session } = world.stripe.purchase("celestial_month");
  const event = world.event("checkout.session.completed", session);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  world.stripe.beforeResponse = () => held;
  const copies = Array.from({ length: 8 }, () => world.deliver(event));
  // The one that won is waiting on Stripe, so the other seven answer first.
  const losers = [];
  await new Promise(resolve => copies.forEach(copy => copy.then(r => losers.push(r.status) === 7 && resolve())));
  assert.deepEqual(losers, Array(7).fill(409));
  release();
  assert.deepEqual((await Promise.all(copies)).map(r => r.status).sort(), [200, ...Array(7).fill(409)]);
  assert.equal(world.stripe.requests.filter(r => r.pathname.endsWith(session.id)).length, 1);
  assert.equal(rows(world, "liora_billing_events")[0].attempt, 1);
});

test("a Stripe outage is retried, and an abandoned event can be taken over", async () => {
  const world = createWorld();
  const { session } = world.stripe.purchase("celestial_month");
  const event = world.event("checkout.session.completed", session);
  world.stripe.down = true;
  assert.equal((await world.deliver(event)).status, 500);
  assert.deepEqual(world.logs, [{ event: "billing_event_failed", type: "checkout.session.completed", stripeStatus: 503 }]);
  world.stripe.down = false;
  assert.equal((await world.deliver(event)).status, 200);

  const store = createBillingStore(world.db);
  assert.equal(await store.takeEvent("evt_abandoned", "invoice.paid", NOW), 1);
  assert.equal(await store.takeEvent("evt_abandoned", "invoice.paid", NOW + 59999), "busy");
  assert.equal(await store.takeEvent("evt_abandoned", "invoice.paid", NOW + 60000), 2);
  await store.finishEvent("evt_abandoned", 1, "failed", NOW + 60001);
  await store.finishEvent("evt_abandoned", 2, "processed", NOW + 60002);
  assert.equal(await store.takeEvent("evt_abandoned", "invoice.paid", NOW + 90000), "done");
});

test("every event type works as the first one received", async () => {
  for (const type of HANDLED_EVENTS) {
    const world = createWorld();
    const p = world.stripe.purchase("infinity_month");
    p.charge.refunded = true;
    const object = type.startsWith("checkout") ? p.session : type.startsWith("invoice") ? p.invoice
      : type.startsWith("customer") ? p.subscription : type === "charge.refunded" ? p.charge : { id: "dp_1", charge: p.charge.id };
    await world.send(type, object);
    assert.equal(rows(world, "liora_billing_subscriptions")[0]?.tier, "infinity", type);
    assert.equal(rows(world, "liora_billing_events")[0].state, "processed", type);
  }
  assert.equal(HANDLED_EVENTS.length, 10);
});

test("an old event arriving after cancellation cannot restore access", async () => {
  const world = createWorld();
  const { subscription, invoice } = await world.member();
  const stale = world.event("customer.subscription.updated", subscription);
  subscription.status = "canceled";
  await world.send("customer.subscription.deleted", subscription);
  assert.equal(stale.data.object.status, "active");
  assert.equal((await world.deliver(stale)).status, 200);
  await world.send("invoice.paid", invoice);
  assert.deepEqual([(await world.membership("alice")).state, (await world.membership("alice")).hasAccess], ["ended", false]);
});

test("a slow read that began before a cancellation cannot overwrite it", async () => {
  const world = createWorld();
  const { subscription } = await world.member();
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let reached;
  const waiting = new Promise(resolve => { reached = resolve; });
  world.stripe.beforeResponse = async path => {
    if (!path.includes("/subscriptions/")) return;
    world.stripe.beforeResponse = null;
    reached();
    await held;
  };
  const slow = world.send("customer.subscription.updated", subscription);
  await waiting;
  subscription.status = "canceled";
  await world.send("customer.subscription.deleted", subscription);
  release();
  await slow;
  assert.equal(rows(world, "liora_billing_subscriptions")[0].status, "canceled");
});

test("other products in the same Stripe account are ignored and not stored", async () => {
  const world = createWorld();
  const other = world.stripe.purchase("celestial_month", { link: "plink_OtherShop" });
  const direct = world.stripe.purchase("celestial_month", { link: null });
  await world.send("checkout.session.completed", other.session);
  await world.send("invoice.paid", other.invoice);
  await world.send("customer.subscription.updated", direct.subscription);
  await world.send("charge.dispute.created", { id: "du_1", charge: other.charge.id });
  assert.equal(rows(world, "liora_billing_subscriptions").length, 0);
  assert.equal(rows(world, "liora_billing_sync").length, 0);
  assert.ok(rows(world, "liora_billing_events").every(row => row.state === "ignored"));
});

test("an unapproved price gives nothing, even through an approved link", async () => {
  const world = createWorld();
  const { subscription, session } = world.stripe.purchase("celestial_month", { price: "price_Unapproved" });
  await world.send("checkout.session.completed", session);
  assert.equal((await world.decide(subscription.id)).status, 409);
  assert.equal(rows(world, "liora_billing_subscriptions")[0].tier, null);
});

test("an unpaid upgrade does not unlock the higher tier; a paid one does", async () => {
  const world = createWorld();
  const { subscription } = await world.member("celestial_month");
  subscription.items.data[0].price.id = PLANS.infinity_month[0];
  await world.send("customer.subscription.updated", subscription);
  assert.equal((await world.membership("alice")).tier, "celestial");
  world.stripe.invoice(subscription, "infinity_month", { created: NOW + 1000 });
  await world.send("customer.subscription.updated", subscription);
  assert.equal((await world.membership("alice")).tier, "infinity");
});

test("claims: codes are single use, short lived, limited and bound to one account", async () => {
  const world = createWorld();
  const { session } = world.stripe.purchase("celestial_month");
  await world.send("checkout.session.completed", session);

  await world.api("POST", "/claims", { account: "alice", body: { email: " Buyer@Example.com " } });
  const { code, to } = world.emails.at(-1);
  assert.equal(to, "buyer@example.com");
  assert.ok(!JSON.stringify(rows(world, "liora_billing_claim_codes")).includes(code));
  // Another account cannot use the code, even knowing it.
  assert.equal((await world.api("POST", "/claims/confirm", { account: "mallory", body: { code } })).status, 400);

  for (let i = 0; i < 5; i += 1) {
    assert.equal((await world.api("POST", "/claims/confirm", { account: "alice", body: { code: "WRONGCODE0" } })).status, 400);
  }
  assert.equal((await world.api("POST", "/claims/confirm", { account: "alice", body: { code } })).status, 400);

  await world.api("POST", "/claims", { account: "alice", body: { email: "buyer@example.com" } });
  world.now += 600000;
  assert.equal((await world.api("POST", "/claims/confirm", { account: "alice", body: { code: world.emails.at(-1).code } })).status, 400);

  await world.api("POST", "/claims", { account: "alice", body: { email: "buyer@example.com" } });
  const spaced = world.emails.at(-1).code.toLowerCase().replace(/^(.{5})/u, "$1-");
  assert.equal((await world.api("POST", "/claims/confirm", { account: "alice", body: { code: spaced } })).status, 200);
  assert.equal((await world.api("POST", "/claims/confirm", { account: "alice", body: { code: spaced } })).status, 400);
});

test("claims: a purchase belongs to one account for good", async () => {
  const world = createWorld();
  await world.member();
  assert.equal((await world.claim("mallory")).status, 400);
  assert.equal(await world.membership("mallory"), null);
  assert.throws(() => world.db.sqlite.exec("UPDATE liora_billing_claims SET account_id = 'mallory'"), /already claimed/);
  assert.throws(() => world.db.sqlite.exec("UPDATE liora_billing_subscriptions SET purchase_email = 'm@example.com'"), /immutable/);
});

test("claims: two people holding valid codes for one inbox cannot both win", async () => {
  const world = createWorld();
  const { session } = world.stripe.purchase("celestial_month");
  await world.send("checkout.session.completed", session);
  const codes = {};
  for (const account of ["alice", "bob"]) {
    await world.api("POST", "/claims", { account, body: { email: "buyer@example.com" } });
    codes[account] = world.emails.at(-1).code;
  }
  const answers = await Promise.all(Object.entries(codes).map(([account, code]) =>
    world.api("POST", "/claims/confirm", { account, body: { code } })));
  assert.deepEqual(answers.map(a => a.status).sort(), [200, 409]);
  assert.equal(rows(world, "liora_billing_claims").length, 1);
});

test("claims: the answer does not reveal who bought, and the code goes to the buyer", async () => {
  const world = createWorld();
  const { session } = world.stripe.purchase("celestial_month", { email: "billing@company.example" });
  await world.send("checkout.session.completed", session);
  const known = await world.api("POST", "/claims", { account: "personal@home.example", body: { email: "billing@company.example" } });
  const unknown = await world.api("POST", "/claims", { account: "personal@home.example", body: { email: "nobody@example.com" } });
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
  assert.deepEqual(world.emails.map(e => e.to), ["billing@company.example"]);
});

test("claims: hourly limits hold per account and per inbox, under concurrency", async () => {
  const world = createWorld();
  const start = (account, email) => world.api("POST", "/claims", { account, body: { email } });
  const burst = await Promise.all(Array.from({ length: 9 }, (_, i) => start("alice", `a${i}@example.com`)));
  assert.equal(burst.filter(r => r.status === 202).length, 5);
  for (let i = 0; i < 5; i += 1) assert.equal((await start(`user${i}`, "victim@example.com")).status, 202);
  assert.equal((await start("user9", "victim@example.com")).status, 429);
  world.now += 3600000;
  assert.equal((await start("alice", "a@example.com")).status, 202);
});

test("claims: failed email delivery is logged without the address or code", async () => {
  const world = createWorld({ sendFails: true });
  await world.send("checkout.session.completed", world.stripe.purchase("celestial_month").session);
  assert.equal((await world.api("POST", "/claims", { account: "alice", body: { email: "buyer@example.com" } })).status, 202);
  assert.deepEqual(world.logs, [{ event: "billing_claim_email_failed" }]);
});

test("renewal extends access only once paid, and access ends without any event", async () => {
  const world = createWorld();
  const { subscription } = await world.member();
  const end = NOW + 30 * DAY;
  world.now = end - 1;
  assert.equal((await world.membership("alice")).hasAccess, true);
  world.now = end;
  assert.deepEqual([(await world.membership("alice")).state, (await world.membership("alice")).hasAccess], ["renewal_pending", false]);

  const { invoice } = world.stripe.invoice(subscription, "celestial_month", { start: end, status: "open" });
  subscription.status = "past_due";
  await world.send("invoice.payment_failed", invoice);
  assert.deepEqual([(await world.membership("alice")).state, (await world.membership("alice")).hasAccess], ["payment_failed", false]);

  invoice.status = "paid";
  subscription.status = "active";
  await world.send("invoice.paid", invoice);
  const renewed = await world.membership("alice");
  assert.deepEqual([renewed.state, renewed.hasAccess, renewed.paidThrough], ["active", true, end + 30 * DAY]);
});

test("cancelling at period end keeps access until the paid-through date", async () => {
  for (const change of [{ cancel_at_period_end: true }, { cancel_at: seconds(NOW + 30 * DAY) }]) {
    const world = createWorld();
    const { subscription } = await world.member();
    Object.assign(subscription, change);
    await world.send("customer.subscription.updated", subscription);
    world.now = NOW + 30 * DAY - 1;
    const canceling = await world.membership("alice");
    assert.deepEqual([canceling.state, canceling.hasAccess, canceling.cancelAt], ["canceling", true, NOW + 30 * DAY]);
    world.now += 1;
    assert.equal((await world.membership("alice")).state, "ended");
    subscription.status = "canceled";
    await world.send("customer.subscription.deleted", subscription);
    assert.equal((await world.membership("alice")).hasAccess, false);
  }
});

test("a full refund removes access at once; a partial refund changes nothing", async () => {
  const world = createWorld();
  const { subscription, charge } = await world.member();
  charge.amount_refunded = 100;
  await world.send("charge.refunded", charge);
  assert.equal((await world.membership("alice")).hasAccess, true);
  Object.assign(charge, { amount_refunded: charge.amount, refunded: true });
  await world.send("charge.refunded", charge);
  assert.deepEqual([(await world.membership("alice")).state, (await world.membership("alice")).hasAccess], ["refunded", false]);
  await world.send("customer.subscription.updated", subscription);
  assert.equal((await world.membership("alice")).hasAccess, false);
});

test("a dispute removes access until the owner deliberately restores it", async () => {
  const world = createWorld();
  const { subscription, charge } = await world.member();
  const dispute = { id: "du_1", charge: charge.id };
  await world.send("charge.dispute.created", dispute);
  assert.equal((await world.membership("alice")).state, "disputed");
  assert.equal((await world.decide(subscription.id)).status, 409);
  assert.equal((await world.membership("alice")).hasAccess, false);
  assert.equal((await world.decide(subscription.id, "authorize", { restore: true })).status, 200);
  assert.equal((await world.membership("alice")).hasAccess, true);
  await world.send("charge.dispute.created", dispute);
  assert.equal((await world.membership("alice")).hasAccess, true);
});

test("a refund that arrives before the purchase still blocks it", async () => {
  const world = createWorld();
  const { session, charge, subscription } = world.stripe.purchase("celestial_month");
  charge.refunded = true;
  await world.send("charge.refunded", charge);
  await world.send("checkout.session.completed", session);
  assert.equal((await world.decide(subscription.id)).status, 409);
});

test("trialing and paused subscriptions have no approved rule and stay closed", async () => {
  for (const status of ["trialing", "paused", "unpaid", "incomplete"]) {
    const world = createWorld();
    const { subscription } = await world.member();
    subscription.status = status;
    await world.send("customer.subscription.updated", subscription);
    assert.equal((await world.membership("alice")).hasAccess, false, status);
  }
});

test("owner actions need the existing passkey and authenticator session", async () => {
  const world = createWorld();
  const { subscription } = world.stripe.purchase("celestial_month");
  await world.send("customer.subscription.created", subscription);
  const list = cookie => world.api("GET", "/owner/purchases", { cookie, account: "alice" });
  assert.equal((await list()).status, 401);
  assert.equal((await list(`__Host-liora-session=${"A".repeat(43)}`)).status, 401);

  const cookie = await world.ownerCookie();
  const { body } = await list(cookie);
  assert.deepEqual([body.purchases[0].email, body.purchases[0].state], ["buyer@example.com", "awaiting_approval"]);

  const { sqlite } = world.db;
  for (const [off, on] of [
    ["UPDATE liora_totp SET revoked_at = enrolled_at", "UPDATE liora_totp SET revoked_at = NULL"],
    ["UPDATE liora_passkeys SET revoked_at = created_at", "UPDATE liora_passkeys SET revoked_at = NULL"],
    ["UPDATE liora_owner SET status = 'disabled'", "UPDATE liora_owner SET status = 'active'"],
    ["UPDATE liora_sessions SET revoked_at = issued_at", "UPDATE liora_sessions SET revoked_at = NULL"]
  ]) {
    sqlite.exec(off);
    assert.equal((await list(cookie)).status, 401, off);
    sqlite.exec(on);
    assert.equal((await list(cookie)).status, 200, on);
  }
  world.now += 3600000;
  assert.equal((await list(cookie)).status, 401);
});

test("cross-site, wrongly typed and tampered requests are refused", async () => {
  const world = createWorld();
  const { subscription } = await world.member();
  const cookie = await world.ownerCookie();
  const post = (path, options) => world.api("POST", path, options);
  assert.equal((await post("/portal", { account: "alice", body: { action: "manage" }, origin: "https://evil.example" })).status, 403);
  assert.equal((await post("/owner/decisions", { cookie, origin: "null", body: { subscriptionId: subscription.id, decision: "authorize" } })).status, 403);
  assert.equal((await post("/owner/decisions", { cookie, body: { subscriptionId: "sub_1/../x", decision: "authorize" } })).status, 400);
  // Claims in the URL or body about who you are, or what you own, do nothing.
  assert.equal(await world.membership("mallory"), null);
  const forged = await world.api("GET", "/membership?account=alice&tier=infinity&session_id=cs_test_1&success=true", { account: "mallory" });
  assert.deepEqual(forged.body, { membership: null, history: [] });
  assert.equal((await post("/portal", { account: "mallory", body: { action: "manage", customer: "cus_1" } })).status, 404);
});

test("billing management uses the member's own Stripe customer", async () => {
  const world = createWorld();
  const { subscription } = await world.member();
  const open = action => world.api("POST", "/portal", { account: "alice", body: { action, customer: "cus_other" } });
  for (const action of ["manage", "payment_method", "cancel"]) {
    assert.equal((await open(action)).body.url, "https://billing.stripe.com/p/session/test");
    assert.equal(world.stripe.requests.at(-1).form.customer, subscription.customer);
    assert.equal(world.stripe.requests.at(-1).form.return_url, `${ORIGIN}/account`);
  }
  assert.equal(world.stripe.requests.at(-1).form["flow_data[subscription_cancel][subscription]"], subscription.id);
  assert.equal((await open("refund")).status, 400);
  world.stripe.down = true;
  assert.equal((await open("manage")).status, 502);
});

test("the dashboard shows history, survives a Stripe outage and leaks nothing", async () => {
  const world = createWorld();
  const { subscription } = await world.member("infinity_year");
  const shown = await world.api("GET", "/membership", { account: "alice" });
  assert.equal(shown.body.history[0].status, "paid");
  const text = JSON.stringify([shown.body, ...shown.headers]);
  for (const secret of [subscription.id, subscription.customer, world.env.LIORA_STRIPE_SECRET_KEY, world.env.LIORA_STRIPE_WEBHOOK_SECRET]) {
    assert.ok(!text.includes(secret));
  }
  assert.equal(shown.headers.get("cache-control"), "no-store");
  assert.equal(shown.headers.get("x-frame-options"), "DENY");
  world.stripe.down = true;
  const degraded = await world.api("GET", "/membership", { account: "alice" });
  assert.deepEqual([degraded.body.history, degraded.body.membership.hasAccess], [null, true]);
});
