// Registration, email verification, passkey, authenticator and sign-in, against real Postgres.
import test from "node:test";
import assert from "node:assert/strict";
import { createPasskeyDevice } from "../test-support/owner-fixture.mjs";
import { createSite, NOW, ORIGIN } from "../test-support/member-fixture.mjs";

const rows = async (site, table) => (await site.pg.query(`SELECT * FROM ${table}`)).rows;
const A = "/api/members/";

test("an emailed code, a passkey and an authenticator create an account and sign it in", async () => {
  const site = await createSite(), ada = await site.buyAndJoin(" Ada@Example.com ");
  assert.deepEqual(ada.steps.map(s => s.status), [202, 200, 200, 200]);
  assert.equal(site.letters[0].to[0].email, "ada@example.com");
  const { body } = await ada.browser.get(`${A}status`);
  assert.deepEqual([body.state, body.email, body.membership.state], ["open", "ada@example.com", "awaiting_approval"]);
  assert.deepEqual([...ada.browser.cookies.keys()], ["__Host-liora-member"]);
  assert.match(ada.steps[3].headers.getSetCookie()[0], /Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=43200$/u);
  assert.equal((await rows(site, "liora_member_signups")).length, 0);
  assert.equal((await ada.browser.post(`${A}sign-out`)).status, 200);
  assert.equal((await ada.browser.get(`${A}status`)).body.state, "sign_in");
  const back = await site.signIn(ada);
  assert.deepEqual([back.first.status, back.second.status], [200, 200]);
  assert.equal((await back.browser.get(`${A}status`)).body.state, "open");
});

test("nothing readable about a customer is in the database or the logs", async () => {
  const site = await createSite(), ada = await site.earlyAccount("ada@example.com");
  const tables = ["liora_members", "liora_member_passkeys", "liora_member_totp", "liora_member_sessions", "liora_member_signups"];
  let dump = JSON.stringify(site.logs);
  for (const table of tables) for (const row of await rows(site, table)) for (const v of Object.values(row)) dump += v instanceof Uint8Array ? Buffer.from(v).toString("latin1") + Buffer.from(v).toString("hex") : String(v);
  for (const secret of ["ada@example.com", ada.secret, ...ada.browser.cookies.values(), site.env.LIORA_DATA_KEY]) assert.ok(!dump.includes(secret), secret);
});

test("the email code is required, limited to five tries, short lived and tied to one browser", async () => {
  const site = await createSite(), browser = site.browser(), start = () => browser.post(`${A}join/begin`, { email: "ada@example.com" });
  await site.buy("ada@example.com"); await start();
  const code = site.lastCode(), wrong = code === "00000000" ? "00000001" : "00000000";
  assert.equal((await browser.post(`${A}join/passkey`, { credential: {} })).status, 410);
  assert.equal((await browser.post(`${A}join/passkey/options`)).status, 410);
  assert.equal((await browser.post(`${A}join/authenticator`, { code: "123456" })).status, 410);
  assert.equal((await site.browser().post(`${A}join/email`, { code })).status, 410);
  for (let i = 0; i < 5; i += 1) assert.equal((await browser.post(`${A}join/email`, { code: wrong })).status, 400);
  assert.equal((await browser.post(`${A}join/email`, { code })).status, 410);
  await start(); site.clock.now += 900000;
  assert.equal((await browser.post(`${A}join/email`, { code: site.lastCode() })).status, 410);
  assert.equal((await rows(site, "liora_members")).length, 0);
});

test("joining does not reveal who has an account, and cannot take one over", async () => {
  const site = await createSite(), ada = await site.earlyAccount("ada@example.com"), thief = site.browser(); await site.buy("new@example.com");
  const known = await thief.post(`${A}join/begin`, { email: "ada@example.com" }), fresh = await site.browser().post(`${A}join/begin`, { email: "new@example.com" });
  assert.deepEqual([known.status, known.body], [fresh.status, fresh.body]);
  assert.match(site.letters.at(-2).subject, /already have/u); assert.doesNotMatch(site.letters.at(-2).textContent, /\d{8}/u);
  for (const code of ["", "00000000", null]) assert.equal((await thief.post(`${A}join/email`, { code })).status, 400);
  assert.equal((await site.signIn(ada)).second.status, 200);
});

test("two people finishing with one address cannot both have it", async () => {
  const site = await createSite(), people = []; await site.buy("ada@example.com");
  for (let i = 0; i < 2; i += 1) {
    const browser = site.browser(), device = createPasskeyDevice(); await browser.post(`${A}join/begin`, { email: "ada@example.com" });
    const { body } = await browser.post(`${A}join/email`, { code: site.lastCode() }), paired = await browser.post(`${A}join/passkey`, { credential: device.create(body.options) });
    people.push([browser, paired.body.secret]);
  }
  const done = await Promise.all(people.map(async ([browser, secret]) => (await browser.post(`${A}join/authenticator`, { code: await site.codeFor(secret) })).status));
  assert.deepEqual(done.sort(), [200, 409]); assert.equal((await rows(site, "liora_members")).length, 1);
});

test("email requests are limited per address, and addresses are checked", async () => {
  const site = await createSite(), begin = email => site.browser().post(`${A}join/begin`, { email }); await site.buy("ada@example.com");
  for (const email of ["", "nope", "a@b", null, "a@b.c, d@e.f"]) assert.equal((await begin(email)).status, 400);
  const burst = await Promise.all(Array.from({ length: 9 }, () => begin("ada@example.com")));
  assert.equal(burst.filter(r => r.status === 202).length, 5); assert.equal(site.letters.length, 5);
  site.clock.now += 3600000; assert.equal((await begin("ada@example.com")).status, 202);
});

test("forged, replayed and foreign passkeys are refused at joining and at sign-in", async () => {
  const site = await createSite();
  for (const forge of [{ origin: "https://evil.example" }, { rpId: "evil.example" }, { verified: false }]) {
    const browser = site.browser(), email = `x${JSON.stringify(forge).length}@example.com`; await site.buy(email); await browser.post(`${A}join/begin`, { email });
    const { body } = await browser.post(`${A}join/email`, { code: site.lastCode() });
    assert.equal((await browser.post(`${A}join/passkey`, { credential: createPasskeyDevice().create(body.options, forge) })).status, 400);
  }
  const ada = await site.earlyAccount("ada@example.com"), browser = site.browser();
  for (const forge of [{ origin: "https://evil.example" }, { tamper: true }, { verified: false }, { userHandle: "AAAA" }]) assert.equal((await site.passkeyStep(ada, browser, forge)).status, 403);
  site.clock.now += 300001;
  const { body } = await browser.post(`${A}sign-in/options`), credential = ada.device.get(body.options);
  assert.equal((await browser.post(`${A}sign-in/passkey`, { credential })).status, 200);
  assert.equal((await browser.post(`${A}sign-in/passkey`, { credential })).status, 410);
  assert.equal((await browser.post(`${A}sign-in/passkey`, { credential: createPasskeyDevice().create({ user: { id: "AA" }, challenge: body.options.challenge }) })).status, 403);
});

test("both factors are needed, each code works once, and guessing is limited", async () => {
  const site = await createSite(), ada = await site.earlyAccount("ada@example.com"), browser = site.browser();
  const code = c => browser.post(`${A}sign-in/code`, { code: c });
  assert.equal((await code(await site.codeFor(ada.secret))).status, 410);
  await site.passkeyStep(ada, browser);
  assert.equal((await browser.get(`${A}status`)).body.state, "sign_in");
  const good = await site.codeFor(ada.secret);
  assert.equal((await code(good)).status, 200);
  await site.passkeyStep(ada, browser); assert.equal((await code(good)).status, 400);
  const bad = good === "000000" ? "000001" : "000000"; for (let i = 0; i < 3; i += 1) assert.equal((await code(bad)).status, 400);
  assert.equal((await code(bad)).status, 429);
  site.clock.now += 300000; await site.passkeyStep(ada, browser); assert.equal((await code(await site.codeFor(ada.secret))).status, 200);
});

test("a session ends after twelve hours and cannot be made up", async () => {
  const site = await createSite(), ada = await site.earlyAccount("ada@example.com");
  site.clock.now = NOW + 43200000 - 1; assert.equal((await ada.browser.get(`${A}status`)).body.state, "open");
  site.clock.now += 1; assert.equal((await ada.browser.get(`${A}status`)).body.state, "sign_in");
  for (const cookie of ["", "A".repeat(43), "x"]) assert.equal((await site.browser().get(`${A}status`, { Cookie: `__Host-liora-member=${cookie}` })).body.state, "sign_in");
});

test("a customer's session is never the owner's, or the reverse", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), owner = await site.owner(), token = [...ada.browser.cookies.values()][0];
  const posing = site.browser(); posing.cookies.set("__Host-liora-session", token);
  for (const path of ["/api/administration/members", "/api/billing/owner/purchases", "/api/vault/owner"]) for (const who of [ada.browser, posing]) assert.equal((await who.get(path)).status, 401, path);
  assert.equal((await owner.get("/api/vault/member")).status, 401); assert.equal((await owner.get("/api/billing/membership")).status, 401);
});

test("requests from other sites change nothing", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), owner = await site.owner();
  const foreign = { Origin: "https://evil.example" };
  assert.equal((await ada.browser.post(`${A}sign-out`, {}, foreign)).status, 403);
  assert.equal((await ada.browser.post("/api/vault/member", { changes: [{ key: "look", base: 0, value: {} }] }, foreign)).status, 400);
  assert.equal((await owner.post("/api/administration/decisions", { id: "x", action: "suspend" }, foreign)).status, 403);
  assert.equal((await ada.browser.get(`${A}status`)).body.state, "open"); assert.ok(ORIGIN.startsWith("https://"));
});

test("missing settings and previews keep every customer door closed", async () => {
  const pool = (await createSite()).pool;
  for (const [name, settings, state] of [["no key", { LIORA_DATA_KEY: undefined }, "closed"], ["weak key", { LIORA_DATA_KEY: "a".repeat(40) }, "closed"]]) {
    const browser = (await createSite({ pool, settings })).browser(); assert.deepEqual((await browser.get(`${A}status`)).body, { state }, name);
    for (const path of ["join/begin", "sign-in/options", "sign-in/passkey", "sign-out"]) assert.equal((await browser.post(A + path, { email: "a@example.com" })).status, 503);
    assert.equal((await browser.get("/api/vault/member")).status, 503);
  }
  const quiet = await createSite({ pool, settings: { LIORA_BREVO_API_KEY: undefined } }), browser = quiet.browser();
  assert.deepEqual((await browser.get(`${A}status`)).body, { state: "sign_in", joining: false });
  assert.deepEqual((await browser.post(`${A}join/begin`, { email: "a@example.com" })).body, { error: "email_unavailable" });
  const preview = (await createSite({ pool, deployContext: "deploy-preview" })).browser();
  assert.deepEqual((await preview.get(`${A}status`)).body, { state: "elsewhere" });
  for (const path of ["join/begin", "sign-in/options"]) assert.equal((await preview.post(A + path)).status, 503);
  for (const path of ["/api/billing/membership", "/api/vault/owner", "/api/vault/member", "/api/administration/members"]) assert.equal((await preview.get(path)).status, 503, path);
});

test("a failed email is logged without the address or the code", async () => {
  const site = await createSite(); await site.buy("ada@example.com"); site.mailDown = true;
  assert.equal((await site.browser().post(`${A}join/begin`, { email: "ada@example.com" })).status, 202);
  assert.deepEqual(site.logs, [{ event: "member_email_failed", reason: "Email service answered 500" }]);
});
