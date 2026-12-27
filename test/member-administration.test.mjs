// The owner's customer list, the pages, and the promises that nothing existing was loosened.
import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createPasskeyDevice } from "../test-support/owner-fixture.mjs";
import { createSite } from "../test-support/member-fixture.mjs";

const LIST = "/api/administration/members", ACT = "/api/administration/decisions", root = new URL("../", import.meta.url);

test("only the owner sees customers, and only what administration needs", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"); await ada.browser.post("/api/vault/member", { changes: [{ key: "journal:j", base: 0, value: { at: 0, item: { id: "j", text: "Private words" } } }] });
  for (const who of [site.browser(), ada.browser]) { assert.equal((await who.get(LIST)).status, 401); assert.equal((await who.post(ACT, { id: "x", action: "suspend" })).status, 401); assert.equal((await who.get("/administration/")).headers.get("location"), "/owner/"); }
  const owner = await site.owner(), { body } = await owner.get(LIST), [one] = body.members; assert.deepEqual(body.connected, { email: true, stripe: true });
  assert.deepEqual([one.email, one.status, one.membership.state, one.savedAt], ["ada@example.com", "active", "active", site.clock.now]); assert.ok(!JSON.stringify(body).includes("Private words"));
  assert.deepEqual(Object.keys(one).sort(), ["email", "id", "joinedAt", "membership", "newKeysUntil", "savedAt", "signedInAt", "status"]); assert.equal((await owner.get("/administration/")).status, 200);
});

test("suspending closes everything at once, and restoring keeps what was saved", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), owner = await site.owner(); await ada.browser.post("/api/vault/member", { changes: [{ key: "about", base: 0, value: { name: "Ada" } }] });
  const [{ id }] = (await owner.get(LIST)).body.members, act = (action, who = id) => owner.post(ACT, { id: who, action });
  assert.equal((await act("suspend")).status, 200); assert.equal((await ada.browser.get("/api/vault/member")).status, 401); assert.equal((await ada.browser.get("/api/billing/membership")).status, 401); assert.equal((await site.passkeyStep(ada, site.browser())).status, 403);
  await act("restore"); const back = await site.signIn(ada); assert.equal((await back.browser.get("/api/vault/member")).body.records[0].value.name, "Ada");
  await act("sign_out"); assert.equal((await back.browser.get("/api/vault/member")).status, 401); assert.equal((await site.signIn(ada)).second.status, 200);
  for (const [who, action, status] of [["nobody", "suspend", 404], [id, "delete", 400], [id, "__proto__", 400], [7, "suspend", 400]]) assert.equal((await act(action, who)).status, status);
});

test("a lost device is replaced only with the owner's permission and the customer's inbox", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), owner = await site.owner(); await ada.browser.post("/api/vault/member", { changes: [{ key: "about", base: 0, value: { name: "Ada" } }] });
  const [{ id }] = (await owner.get(LIST)).body.members; assert.equal((await owner.post(ACT, { id, action: "allow_new_keys" })).status, 200);
  const next = await site.join("ada@example.com", { device: createPasskeyDevice() }); assert.equal(next.steps[3].status, 200); assert.equal((await next.browser.get("/api/vault/member")).body.records[0].value.name, "Ada");
  assert.equal((await ada.browser.get("/api/members/status")).body.state, "sign_in"); assert.equal((await site.passkeyStep(ada, site.browser())).status, 403); assert.equal((await site.signIn(next)).second.status, 200);
  await site.browser().post("/api/members/join/begin", { email: "ada@example.com" }); assert.match(site.letters.at(-1).subject, /already have/u);
  await owner.post(ACT, { id, action: "allow_new_keys" }); site.clock.now += 86400001; await site.browser().post("/api/members/join/begin", { email: "ada@example.com" }); assert.match(site.letters.at(-1).subject, /already have/u);
});

test("the owner's My Universe is the same page with saving added, and needs no membership", async () => {
  const site = await createSite(), owner = await site.owner(), page = await owner.get("/universe/"), original = await readFile(new URL("design-preview/public/universe/index.html", root), "utf8");
  assert.equal(page.status, 200); assert.match(page.body, /<html data-vault="owner" /u); assert.match(page.body, /src="\/members\/start\.js"/u); assert.doesNotMatch(page.body, /src="\/(?:assets\/js\/app|owner\/universe)\.js"/u);
  assert.equal(page.body.replace(' data-vault="owner"', "").replace("/members/start.js", "/assets/js/app.js").replace('<link rel="stylesheet" href="/owner/owner.css">\n', ""), original);
  assert.equal(page.headers.get("cache-control"), "private, no-store"); assert.equal((await site.browser().get("/universe/")).status, 303);
});

test("pages carry the site's protections, use no inline code and reach nothing outside", async () => {
  const site = await createSite(), dir = new URL("members/public/", root), names = await readdir(dir);
  for (const path of ["/members/", ...names.filter(n => !n.endsWith(".html")).map(n => `/members/${n}`)]) { const { status, headers } = await site.browser().get(path); assert.equal(status, 200, path); assert.match(headers.get("content-security-policy"), /default-src 'none'; script-src 'self'; .*frame-ancestors 'none'$/u); assert.equal(headers.get("x-content-type-options"), "nosniff"); }
  for (const path of ["/members/index.html", "/members/administration.html", "/members/nope.js", "/members/../src/index.mjs", "/administration/x"]) assert.equal((await site.browser().get(path)).status, 503, path);
  for (const name of names) { const text = await readFile(new URL(name, dir), "utf8"); assert.doesNotMatch(text, /https?:\/\/|innerHTML|insertAdjacentHTML|document\.cookie|<script(?![^>]*\ssrc=)|\sstyle="/u, name); }
});

test("each address belongs to exactly one function, and bundled folders exist", async () => {
  for (const folder of ["netlify/functions/", "design-preview/functions/"]) {
    const configs = await Promise.all((await readdir(new URL(folder, root))).map(async name => [name, (await import(new URL(folder + name, root))).config])), [, all] = configs.find(([name]) => name === "worker.mjs"), named = configs.filter(([name]) => name !== "worker.mjs").flatMap(([, c]) => c.path);
    assert.equal(new Set(named).size, named.length); assert.deepEqual([...all.excludedPath].sort(), named.sort());
    for (const [, { includedFiles = [] }] of configs) for (const pattern of includedFiles) assert.ok(existsSync(new URL(pattern.replace("**", ""), new URL(folder, root))), pattern);
  }
});

test("existing sign-in, security and billing code is only used, never replaced", async () => {
  for (const name of await readdir(new URL("src/members/", root))) { const text = await readFile(new URL(`src/members/${name}`, root), "utf8"); assert.doesNotMatch(text, /(?:INSERT INTO|UPDATE|DELETE FROM) liora_(?:owner|passkeys|totp|sessions|auth|billing)/u, name); }
});
