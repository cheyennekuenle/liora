// Payment first: every way of registering without an eligible, paid, unclaimed purchase, and the way that works.
import test from "node:test";
import assert from "node:assert/strict";
import { DAY } from "../test-support/billing-fixture.mjs";
import { createPasskeyDevice } from "../test-support/owner-fixture.mjs";
import { createSite } from "../test-support/member-fixture.mjs";

const A = "/api/members/", EMAIL = "ada@example.com";
const count = async (site, table) => (await site.pg.query(`SELECT COUNT(*)::int AS n FROM ${table}`)).rows[0].n;
const claims = async site => (await site.pg.query("SELECT subscription_id, account_id FROM liora_billing_claims")).rows;
/** Asks for a code, and returns what the visitor saw and how many letters went out. */
async function ask(site, email = EMAIL, browser = site.browser(), path = "join/begin", extra = {}) {
  const before = site.letters.length, answer = await browser.post(A + path, { email, ...extra });
  return { browser, status: answer.status, body: answer.body, sent: site.letters.length - before };
}
async function assertNobodyJoined(site) {
  for (const table of ["liora_members", "liora_member_passkeys", "liora_member_totp", "liora_member_sessions", "liora_billing_claims"]) assert.equal(await count(site, table), 0, table);
}
/** A registration taken as far as the authenticator, ready to finish. */
async function almost(site, email = EMAIL) {
  const { browser } = await ask(site, email), { body } = await browser.post(`${A}join/email`, { code: site.lastCode() });
  const paired = await browser.post(`${A}join/passkey`, { credential: createPasskeyDevice().create(body.options) });
  return async () => browser.post(`${A}join/authenticator`, { code: await site.codeFor(paired.body.secret) });
}

test("the whole journey: pay, return, prove the email, passkey, authenticator, approval, My Universe", async () => {
  const site = await createSite(), browser = site.browser();
  const { subscription } = await site.buy(" Ada@Example.com ", "infinity_year");
  const page = await browser.get("/members/join/"); assert.equal(page.status, 200); assert.match(page.body, /members\.js/u);
  const ada = await site.join(EMAIL, { browser });
  assert.deepEqual(ada.steps.map(s => s.status), [202, 200, 200, 200]);
  assert.equal(site.letters.at(-1).to[0].email, EMAIL);
  const { body } = await browser.get(`${A}status`);
  assert.deepEqual([body.membership.state, body.membership.tier, body.membership.hasAccess], ["awaiting_approval", "infinity", false]);
  assert.equal((await browser.get("/members/universe/")).headers.get("location"), "/account"); assert.equal((await browser.get("/api/vault/member")).status, 403);
  await site.decide(subscription.id);
  assert.equal((await browser.get("/members/universe/")).status, 200); assert.equal((await browser.get("/api/vault/member")).status, 200);
  assert.equal((await site.signIn(ada)).second.status, 200);
});

test("without a purchase no code is sent, the answer gives nothing away, and no step can be reached", async () => {
  const site = await createSite(); await site.buy("paid@example.com");
  const paid = await ask(site, "paid@example.com"), unpaid = await ask(site);
  assert.deepEqual([paid.status, paid.body, paid.sent], [202, { sent: true }, 1]);
  assert.deepEqual([unpaid.status, unpaid.body, unpaid.sent], [202, { sent: true }, 0]);
  const { browser } = unpaid, credential = createPasskeyDevice().create({ user: { id: "AA" }, challenge: "A".repeat(43) });
  assert.equal((await browser.post(`${A}join/email`, { code: site.lastCode() })).status, 400);
  assert.equal((await browser.post(`${A}join/passkey/options`)).status, 410);
  assert.equal((await browser.post(`${A}join/passkey`, { credential })).status, 410);
  assert.equal((await browser.post(`${A}join/authenticator`, { code: "123456" })).status, 410);
  await assertNobodyJoined(site);
});

test("a forged return from checkout proves nothing", async () => {
  const site = await createSite(), { session, subscription } = site.stripe.purchase("celestial_month", { email: "victim@example.com" }), browser = site.browser();
  await site.hook("checkout.session.completed", session);
  const claimsToHavePaid = { session_id: session.id, checkout_session_id: session.id, subscriptionId: subscription.id, paid: true, purchases: [subscription.id], email_verified: true };
  assert.equal((await browser.get(`/members/join/?session_id=${session.id}&redirect_status=succeeded`)).status, 200);
  const forged = await ask(site, EMAIL, browser, `join/begin?session_id=${session.id}&paid=true`, claimsToHavePaid);
  assert.deepEqual([forged.status, forged.sent], [202, 0]);
  assert.equal((await browser.post(`${A}join/authenticator`, { code: "123456", ...claimsToHavePaid })).status, 410);
  await assertNobodyJoined(site);
});

test("knowing a buyer's address is not enough: the code goes to the buyer's inbox alone", async () => {
  const site = await createSite(); await site.buy(EMAIL);
  const thief = await ask(site); assert.deepEqual(site.letters.at(-1).to, [{ email: EMAIL }]);
  const right = site.lastCode(), wrong = right === "00000000" ? "00000001" : "00000000";
  for (let i = 0; i < 5; i += 1) assert.equal((await thief.browser.post(`${A}join/email`, { code: wrong })).status, 400);
  assert.equal((await thief.browser.post(`${A}join/email`, { code: right })).status, 410);
  await assertNobodyJoined(site);
});

test("unpaid, cancelled, refunded, disputed, expired and unapproved purchases do not count", async () => {
  const cases = {
    "checkout abandoned": async site => { const { session, subscription, invoice } = site.stripe.purchase("celestial_month", { email: EMAIL, paid: false, status: "incomplete" }); session.status = "open"; invoice.status = "open"; subscription.status = "incomplete"; },
    "checkout expired": async site => { const { session } = site.stripe.purchase("celestial_month", { email: EMAIL, paid: false, status: "incomplete_expired" }); session.status = "expired"; await site.hook("checkout.session.expired", session); },
    "payment never arrived": async site => { await site.buy(EMAIL, "celestial_month", { paid: false }); },
    "delayed payment failed": async site => { const { session } = await site.buy(EMAIL, "celestial_month", { paid: false, status: "incomplete" }); await site.hook("checkout.session.async_payment_failed", session); },
    "subscription cancelled": async site => { const { subscription } = await site.buy(EMAIL); subscription.status = "canceled"; await site.hook("customer.subscription.deleted", subscription); },
    refunded: async site => { const { charge } = await site.buy(EMAIL); charge.refunded = true; await site.hook("charge.refunded", charge); },
    disputed: async site => { const { charge } = await site.buy(EMAIL); await site.hook("charge.dispute.created", { id: "du_1", charge: charge.id }); },
    "period ended": async site => { await site.buy(EMAIL); site.clock.now += 31 * DAY; },
    "someone else's payment link": async site => { await site.buy(EMAIL, "celestial_month", { link: "plink_Other" }); },
    "a price that is not Liora's": async site => { await site.buy(EMAIL, "celestial_month", { price: "price_Other" }); }
  };
  for (const [name, happen] of Object.entries(cases)) {
    const site = await createSite(); await happen(site);
    const { status, sent, browser } = await ask(site);
    assert.deepEqual([status, sent], [202, 0], name);
    // Even someone who somehow had the right code is stopped by the next check.
    const guess = await leakCode(site, browser); assert.deepEqual([guess.status, guess.body.error], [403, "payment_required"], name);
    assert.equal((await browser.post(`${A}join/passkey/options`)).status, 410, name);
    await assertNobodyJoined(site);
  }
});
/** Replaces the unknown code with a known one, as if it had been guessed. */
async function leakCode(site, browser) {
  const { keyedDigest } = await import("../src/members/seal.mjs"), { loadDataKeys } = await import("../src/members/config.mjs"), { hashSessionToken } = await import("../src/security/session-token.mjs");
  const keys = await loadDataKeys(site.env.LIORA_DATA_KEY), token = await hashSessionToken(browser.cookies.get("__Host-liora-join"));
  await site.pg.query("UPDATE liora_member_signups SET code_hash = $1 WHERE token_hash = $2", [await keyedDigest(keys.lookup, `email-code:${token}:12345678`), token]);
  return browser.post(`${A}join/email`, { code: "12345678" });
}

test("money returned halfway through stops the account from being created", async () => {
  const site = await createSite(), { charge } = await site.buy(EMAIL), finish = await almost(site);
  charge.refunded = true; await site.hook("charge.refunded", charge);
  const end = await finish(); assert.deepEqual([end.status, end.body.error], [403, "payment_required"]);
  await assertNobodyJoined(site);
});

test("Stripe is asked directly, so a refund, dispute or cancellation nobody told Liora about still counts", async () => {
  const silent = { refund: p => { p.charge.refunded = true; }, dispute: p => { p.charge.disputed = true; }, cancellation: p => { p.subscription.status = "canceled"; } };
  for (const [name, happen] of Object.entries(silent)) {
    const before = await createSite(); happen(await before.buy(EMAIL)); assert.equal((await ask(before)).sent, 0, name); await assertNobodyJoined(before);
    const during = await createSite(), purchase = await during.buy(EMAIL), finish = await almost(during); happen(purchase);
    assert.equal((await finish()).status, 403, name); await assertNobodyJoined(during);
  }
});

test("a purchase the owner restored after a refund may register", async () => {
  const site = await createSite(), { subscription, charge } = await site.buy(EMAIL); charge.refunded = true; await site.hook("charge.refunded", charge);
  assert.equal((await ask(site)).sent, 0); await site.decide(subscription.id, "authorize", { restore: true });
  assert.equal((await site.join(EMAIL)).steps[3].status, 200);
});

test("if Stripe cannot be reached at the last step nothing is created, and it can be tried again", async () => {
  const site = await createSite(); await site.buy(EMAIL); const finish = await almost(site); site.stripe.down = true;
  const during = await finish(); assert.deepEqual([during.status, during.body.error], [503, "memberships_unavailable"]); await assertNobodyJoined(site);
  site.stripe.down = false; assert.equal((await finish()).status, 200);
});

test("one purchase makes one account, and neither exists without the other", async () => {
  const site = await createSite(), { subscription } = await site.buy(EMAIL), finishers = [await almost(site), await almost(site)];
  assert.deepEqual((await Promise.all(finishers.map(finish => finish()))).map(r => r.status).sort(), [200, 409]);
  assert.equal(await count(site, "liora_members"), 1);
  const [claim] = await claims(site); assert.equal((await claims(site)).length, 1); assert.equal(claim.subscription_id, subscription.id);
  assert.equal(claim.account_id, (await site.pg.query("SELECT account_id FROM liora_members")).rows[0].account_id);
  const again = await ask(site); assert.equal(again.sent, 1); assert.match(site.letters.at(-1).subject, /already have/u); assert.doesNotMatch(site.letters.at(-1).textContent, /\d{8}/u);
});

test("a purchase already connected to an existing account cannot open a second one", async () => {
  const site = await createSite(), early = await site.earlyAccount("early@example.com"); await site.buy("work@example.com");
  const finish = await almost(site, "work@example.com");
  assert.deepEqual((await site.claim(early, "work@example.com")).body, { claimed: 1 });
  assert.equal((await finish()).status, 403); assert.equal(await count(site, "liora_members"), 1); assert.equal((await claims(site)).length, 1);
  assert.equal((await ask(site, "work@example.com")).sent, 0);
});

test("racing to connect one purchase two ways leaves one owner of it", async () => {
  const site = await createSite(), early = await site.earlyAccount("early@example.com"); await site.buy("work@example.com");
  const finish = await almost(site, "work@example.com"); await early.browser.post("/api/billing/claims", { email: "work@example.com" });
  const code = /code is (\w{10})/u.exec(site.letters.at(-1).textContent)[1];
  const [joined, claimed] = await Promise.all([finish(), early.browser.post("/api/billing/claims/confirm", { code })]);
  assert.equal((await claims(site)).length, 1); assert.equal([joined, claimed].filter(r => r.status === 200).length, 1);
  assert.equal(await count(site, "liora_members"), joined.status === 200 ? 2 : 1);
});

test("a buyer who returns before Stripe's message is found by asking Stripe", async () => {
  const site = await createSite(); site.stripe.purchase("celestial_year", { email: EMAIL }); assert.equal(await count(site, "liora_billing_subscriptions"), 0);
  const ada = await site.join(EMAIL); assert.equal(ada.steps[3].status, 200); assert.equal((await claims(site)).length, 1);
  const quiet = await createSite(); quiet.stripe.purchase("celestial_year", { email: EMAIL }); quiet.stripe.down = true;
  const during = await ask(quiet); assert.deepEqual([during.status, during.sent], [202, 0]);
  assert.deepEqual(quiet.logs, [{ event: "member_purchase_check_failed", stripeStatus: 503 }]);
  quiet.stripe.down = false; assert.equal((await ask(quiet)).sent, 1);
});

test("a delayed payment counts from the moment it arrives", async () => {
  const site = await createSite(), { session, invoice } = await site.buy(EMAIL, "celestial_month", { paid: false });
  assert.equal((await ask(site)).sent, 0);
  invoice.status = "paid"; session.payment_status = "paid"; await site.hook("checkout.session.async_payment_succeeded", session);
  assert.equal((await ask(site)).sent, 1);
});

test("a buyer who cancelled the renewal has still paid, and may join", async () => {
  const site = await createSite(), { subscription } = await site.buy(EMAIL);
  subscription.cancel_at_period_end = true; await site.hook("customer.subscription.updated", subscription);
  assert.equal((await site.join(EMAIL)).steps[3].status, 200);
});

test("without Stripe nobody new can join; existing customers sign in, and may replace lost keys", async () => {
  const site = await createSite(), ada = await site.member(EMAIL), owner = await site.owner();
  const [{ id }] = (await owner.get("/api/administration/members")).body.members; await owner.post("/api/administration/decisions", { id, action: "allow_new_keys" });
  delete site.env.LIORA_STRIPE_SECRET_KEY;
  const closed = await ask(site, "new@example.com"); assert.deepEqual([closed.status, closed.body.error, closed.sent], [503, "memberships_unavailable", 0]);
  assert.equal((await site.signIn(ada)).second.status, 200); assert.equal((await ask(site)).sent, 1);
});

test("replacing lost keys needs no second purchase, and keeps the first", async () => {
  const site = await createSite(), ada = await site.member(EMAIL), owner = await site.owner(), before = await claims(site);
  const [{ id }] = (await owner.get("/api/administration/members")).body.members; await owner.post("/api/administration/decisions", { id, action: "allow_new_keys" });
  const next = await site.join(EMAIL); assert.equal(next.steps[3].status, 200); assert.deepEqual(await claims(site), before);
  assert.equal((await next.browser.get("/api/vault/member")).status, 200); assert.equal((await ada.browser.get("/api/vault/member")).status, 401);
});

test("accounts from before payment came first still sign in, buy and connect their purchase", async () => {
  const site = await createSite(), early = await site.earlyAccount(EMAIL), back = await site.signIn(early);
  assert.equal((await back.browser.get(`${A}status`)).body.membership, null);
  const { subscription } = await site.buy(EMAIL); await ask(site); assert.match(site.letters.at(-1).textContent, /\/activate/u);
  assert.deepEqual((await site.claim(back)).body, { claimed: 1 }); await site.decide(subscription.id);
  assert.equal((await back.browser.get("/members/universe/")).status, 200);
});
