// Who may enter the workspace: every page, script and API, for every kind of visitor, by direct address.
import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { DAY } from "../test-support/billing-fixture.mjs";
import { createSite, NOW } from "../test-support/member-fixture.mjs";
import { doorFor } from "../src/members/pages.mjs";

const PAGES = ["/members/universe", "/members/universe/", "/members/universe/?from=email"];
const OPEN_SCRIPTS = ["boot", "dom", "art", "model", "dates", "time"].map(name => `${name}.js`);
const design = await readdir(new URL("../design-preview/public/assets/js/", import.meta.url), { recursive: true });
const SCRIPTS = [
  ...design.filter(name => name.endsWith(".js") && !OPEN_SCRIPTS.includes(name)).map(name => `/assets/js/${name}`),
  ...["start", "saving", "records", "controls"].map(name => `/members/${name}.js`)
];
const CHANGE = { changes: [{ key: "about", base: 0, value: { name: "Someone" } }] };

/** Every way in is closed: pages redirect to `door`, and everything else answers `status`. */
async function assertShut(browser, { door, status, billing = true }) {
  for (const path of PAGES) {
    const page = await browser.get(path);
    assert.deepEqual([page.status, page.headers.get("location"), page.body], [303, door, ""], path);
    assert.equal(page.headers.get("cache-control"), "no-store");
  }
  for (const path of SCRIPTS) {
    const script = await browser.get(path);
    assert.equal(script.status, status, path);
    assert.doesNotMatch(script.headers.get("content-type"), /javascript/u, path);
  }
  assert.equal((await browser.get("/api/vault/member")).status, status);
  assert.equal((await browser.post("/api/vault/member", CHANGE)).status, status);
  await assertNotOwner(browser, billing);
}
/** A customer, paid or not, never reaches what belongs to the owner. Without Stripe, billing answers nobody. */
async function assertNotOwner(browser, billing = true) {
  for (const path of ["/universe/", "/administration/"]) assert.equal((await browser.get(path)).headers.get("location"), "/owner/", path);
  for (const path of ["/api/vault/owner", "/api/administration/members", "/members/administration.js"]) assert.equal((await browser.get(path)).status, 401, path);
  assert.equal((await browser.get("/api/billing/owner/purchases")).status, billing ? 401 : 503);
}
async function assertOpen(browser) {
  for (const path of PAGES) assert.equal((await browser.get(path)).status, 200, path);
  for (const path of SCRIPTS) {
    const script = await browser.get(path);
    assert.equal(script.status, 200, path);
    assert.equal(script.headers.get("cache-control"), "private, no-store", path);
  }
  assert.equal((await browser.get("/api/vault/member")).status, 200);
  await assertNotOwner(browser);
}

test("signed out: everything is closed, and pages lead to signing in", async () => {
  const site = await createSite(), visitor = site.browser();
  await assertShut(visitor, { door: "/members/", status: 401 });
  visitor.cookies.set("__Host-liora-member", "A".repeat(43));
  await assertShut(visitor, { door: "/members/", status: 401 });
});

test("signed in but unpaid: everything is closed, and pages lead to memberships", async () => {
  const site = await createSite(), ada = await site.earlyAccount("ada@example.com");
  await assertShut(ada.browser, { door: "/pricing", status: 403 });
});

test("bought but the payment never arrived: still unpaid", async () => {
  const site = await createSite(), ada = await site.earlyAccount("ada@example.com");
  const { session, subscription } = site.stripe.purchase("celestial_month", { email: "ada@example.com", paid: false });
  await site.hook("checkout.session.completed", session);
  assert.equal((await site.decide(subscription.id)).status, 409);
  await assertShut(ada.browser, { door: "/pricing", status: 403 });
});

test("paid but not connected to the account: closed", async () => {
  const site = await createSite(), ada = await site.earlyAccount("ada@example.com");
  const { session, subscription } = site.stripe.purchase("celestial_month", { email: "ada@example.com" });
  await site.hook("checkout.session.completed", session); await site.decide(subscription.id);
  await assertShut(ada.browser, { door: "/pricing", status: 403 });
});

test("paid but unapproved: closed, and pages lead to their own membership", async () => {
  const site = await createSite(), ada = await site.earlyAccount("ada@example.com");
  const { session, subscription } = site.stripe.purchase("infinity_year", { email: "ada@example.com" });
  await site.hook("checkout.session.completed", session); await site.claim(ada);
  await assertShut(ada.browser, { door: "/account", status: 403 });
  await site.decide(subscription.id); await assertOpen(ada.browser);
  await site.decide(subscription.id, "revoke"); await assertShut(ada.browser, { door: "/account", status: 403 });
});

test("paid and approved: the workspace opens, for them alone", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), eve = await site.earlyAccount("eve@example.com");
  await assertOpen(ada.browser);
  await assertShut(eve.browser, { door: "/pricing", status: 403 });
});

test("refunded or disputed: closed at once, in the same session", async () => {
  for (const [event, state] of [["charge.refunded", "refunded"], ["charge.dispute.created", "disputed"]]) {
    const site = await createSite(), ada = await site.member("ada@example.com"), { charge } = ada.purchase;
    await assertOpen(ada.browser);
    charge.refunded = true;
    assert.equal((await site.hook(event, event === "charge.refunded" ? charge : { id: "du_1", charge: charge.id })).status, 200);
    assert.equal((await ada.browser.get("/api/members/status")).body.membership.state, state);
    await assertShut(ada.browser, { door: "/pricing", status: 403 });
  }
});

test("expired: closed the moment the paid period ends, even if Stripe says nothing", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), { subscription } = ada.purchase;
  const { paidThrough } = (await ada.browser.get("/api/members/status")).body.membership;
  site.clock.now = paidThrough - 60000; const last = await site.signIn(ada); await assertOpen(last.browser);
  site.clock.now = paidThrough; await assertShut(last.browser, { door: "/account", status: 403 });
  subscription.status = "past_due"; await site.hook("customer.subscription.updated", subscription); await assertShut(last.browser, { door: "/pricing", status: 403 });
  subscription.status = "canceled"; await site.hook("customer.subscription.deleted", subscription);
  assert.equal((await last.browser.get("/api/members/status")).body.membership.state, "ended");
  await assertShut(last.browser, { door: "/pricing", status: 403 });
});

test("an expired session closes everything, whatever was paid", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com");
  site.clock.now += DAY; assert.ok(site.clock.now < NOW + 10 * DAY);
  await assertShut(ada.browser, { door: "/members/", status: 401 });
});

test("the owner needs no membership, and loses everything on signing out", async () => {
  const site = await createSite(), owner = await site.owner();
  delete site.env.LIORA_STRIPE_SECRET_KEY;
  for (const path of ["/universe/", "/administration/", "/api/vault/owner", "/members/administration.js", ...SCRIPTS]) assert.equal((await owner.get(path)).status, 200, path);
  owner.cookies.clear();
  await assertShut(owner, { door: "/members/", status: 401, billing: false });
});

test("if Stripe is disconnected nobody is let in, and nobody is asked to pay again", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com");
  delete site.env.LIORA_STRIPE_WEBHOOK_SECRET;
  await assertShut(ada.browser, { door: "/members/", status: 403, billing: false });
});

test("previews open nothing to anyone, even with a paid member's cookie", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com");
  const preview = await createSite({ deployContext: "deploy-preview", pool: site.pool, settings: site.env });
  for (const cookies of [new Map(), ada.browser.cookies]) {
    const visitor = preview.browser(); for (const [name, value] of cookies) visitor.cookies.set(name, value);
    for (const path of PAGES) assert.equal((await visitor.get(path)).headers.get("location"), "/members/", path);
    for (const path of SCRIPTS) assert.equal((await visitor.get(path)).status, 401, path);
    for (const path of ["/universe/", "/administration/"]) assert.equal((await visitor.get(path)).headers.get("location"), "/owner/", path);
    for (const path of ["/app/", "/system/", "/universe/index.html", "/members/universe/index.html"]) assert.equal((await visitor.get(path)).status, 503, path);
    for (const path of ["/api/vault/member", "/api/vault/owner", "/api/administration/members", "/api/billing/membership"]) assert.equal((await visitor.get(path)).status, 503, path);
  }
});

test("only someone waiting on Liora or Stripe is spared the memberships page", () => {
  const door = state => doorFor({ access: "closed", state });
  for (const state of ["awaiting_approval", "renewal_pending"]) assert.equal(door(state), "/account");
  for (const state of [null, "awaiting_payment", "payment_failed", "refunded", "disputed", "ended", "inactive", "unrecognized_plan"]) assert.equal(door(state), "/pricing");
  assert.equal(door("unavailable"), "/members/"); assert.equal(doorFor({ access: "signed_out" }), "/members/");
});

test("no page or script decides access from the deploy context", async () => {
  const text = await readFile(new URL("../src/members/netlify.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(text, /context\.deploy\.context\s*[!=]==?/u);
});
