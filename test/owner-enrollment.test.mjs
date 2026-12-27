// The owner's enrollment and sign-in, from invitation to session, against real Postgres.
import test from "node:test";
import assert from "node:assert/strict";
import { isOwnerSession } from "../src/billing/owner-session.mjs";
import { SESSION_COOKIE_NAME } from "../src/security/session-token.mjs";
import { generateTotpCode } from "../src/security/totp.mjs";
import { createHarness, createPasskeyDevice, INVITATION, ORIGIN } from "../test-support/owner-fixture.mjs";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const decode = text => {
  const bits = [...text].map(c => ALPHABET.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Uint8Array.from(bits.match(/.{8}/gu), byte => parseInt(byte, 2));
};
const codeFor = (secret, now) => generateTotpCode({ secret: decode(secret), nowMs: now });
const count = async (h, table, where = "TRUE") => Number((await h.pool.pg.query(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)).rows[0].n);

async function enroll(h, { device = createPasskeyDevice(), invitation = INVITATION, browser = h.browser() } = {}) {
  const begun = await browser.post("enroll/begin", { invitation });
  assert.equal(begun.status, 200);
  const paired = await browser.post("enroll/passkey", { credential: device.create(begun.body.options) });
  assert.equal(paired.status, 200);
  const done = await browser.post("enroll/authenticator", { code: await codeFor(paired.body.secret, h.clock.now) });
  assert.deepEqual([done.status, done.body], [200, { enrolled: true }]);
  h.clock.now += 30000;
  return { device, secret: paired.body.secret, begun, paired };
}
async function passkeyStep(browser, device, forge) {
  const { body } = await browser.post("sign-in/options");
  return browser.post("sign-in/passkey", { credential: device.get(body.options, forge) });
}
async function signIn(h, { device, secret }, browser = h.browser()) {
  assert.equal((await passkeyStep(browser, device)).status, 200);
  const result = await browser.post("sign-in/code", { code: await codeFor(secret, h.clock.now) });
  assert.equal(result.status, 200);
  return { browser, result };
}

test("an invitation, a passkey and a code enroll the owner, who can then sign in", async () => {
  const h = await createHarness(), browser = h.browser();
  assert.deepEqual((await browser.get("status")).body, { state: "invitation" });
  const owner = await enroll(h, { browser });
  assert.deepEqual((await browser.get("status")).body, { state: "sign_in", invited: false });
  assert.equal(browser.cookies.size, 0);

  const { result } = await signIn(h, owner, browser);
  const cookie = result.headers.getSetCookie().find(line => line.startsWith(SESSION_COOKIE_NAME));
  assert.match(cookie, /; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600$/u);
  assert.deepEqual((await browser.get("status")).body, { state: "open", expiresAt: h.clock.now + 3600000 });
  assert.deepEqual((await h.browser().get("status")).body, { state: "sign_in", invited: false });

  // The same check already guarding membership approvals recognises this session.
  const request = new Request(ORIGIN, { headers: { Cookie: `${SESSION_COOKIE_NAME}=${browser.cookies.get(SESSION_COOKIE_NAME)}` } });
  assert.equal(await isOwnerSession(request, h.db, h.clock.now), true);
  h.clock.now += 3600000;
  assert.equal((await browser.get("status")).body.state, "sign_in");
});

test("signing out ends the session on the server, not only in the browser", async () => {
  const h = await createHarness(), { browser } = await signIn(h, await enroll(h));
  const kept = browser.cookies.get(SESSION_COOKIE_NAME);
  assert.equal((await browser.post("sign-out")).status, 200);
  browser.cookies.set(SESSION_COOKIE_NAME, kept);
  assert.equal((await browser.get("status")).body.state, "sign_in");
});

test("an invitation works once, and only when it matches exactly", async () => {
  const h = await createHarness();
  for (const invitation of ["", "wrong", `${INVITATION}x`, null, 5, [INVITATION]]) {
    const result = await h.browser().post("enroll/begin", { invitation });
    assert.deepEqual([result.status, result.body], [403, { error: "invitation_refused" }]);
    assert.equal(result.headers.get("set-cookie"), null);
  }
  assert.equal(await count(h, "liora_owner"), 0);
  h.clock.now += 300000;
  await enroll(h);
  assert.equal((await h.browser().post("enroll/begin", { invitation: INVITATION })).status, 403);
});

test("invitation guesses are limited", async () => {
  const h = await createHarness();
  const statuses = await Promise.all(Array.from({ length: 12 }, () => h.browser().post("enroll/begin", { invitation: "guess" }).then(r => r.status)));
  assert.equal(statuses.filter(status => status === 403).length, 10);
  assert.equal(statuses.filter(status => status === 429).length, 2);
});

test("a weak or missing invitation or key keeps the door closed", async () => {
  for (const invitation of [undefined, "", "too-short-to-be-safe", "a".repeat(40)]) {
    const h = await createHarness({ invitation });
    h.settings.LIORA_OWNER_INVITATION = invitation;
    assert.deepEqual((await h.browser().get("status")).body, { state: "closed" });
    assert.equal((await h.browser().post("enroll/begin", { invitation: invitation ?? "" })).status, 403);
  }
  for (const key of ["", "short", "!".repeat(44), "thirty-one-characters-is-short!"]) {
    const h = await createHarness({ key });
    assert.deepEqual((await h.browser().get("status")).body, { state: "closed" });
    assert.equal((await h.browser().post("enroll/begin", { invitation: INVITATION })).status, 503);
  }
});

test("previews never enroll or sign anyone in", async () => {
  for (const deployContext of ["deploy-preview", "branch-deploy", "dev", undefined]) {
    const h = await createHarness({ deployContext: deployContext ?? "unknown" });
    assert.deepEqual((await h.browser().get("status")).body, { state: "elsewhere" });
    for (const path of ["enroll/begin", "sign-in/options", "sign-out"]) assert.equal((await h.browser().post(path, { invitation: INVITATION })).status, 503);
  }
});

test("nothing can sign in until both factors are proven", async () => {
  const h = await createHarness(), browser = h.browser(), device = createPasskeyDevice();
  const { body } = await browser.post("enroll/begin", { invitation: INVITATION });
  assert.equal((await browser.post("enroll/authenticator", { code: "000000" })).status, 410);
  const { body: paired } = await browser.post("enroll/passkey", { credential: device.create(body.options) });
  assert.equal((await browser.post("sign-in/options")).status, 409);
  assert.equal(await count(h, "liora_passkeys") + await count(h, "liora_totp"), 0);

  const wrong = String((Number(await codeFor(paired.secret, h.clock.now)) + 1) % 1000000).padStart(6, "0");
  assert.equal((await browser.post("enroll/authenticator", { code: wrong })).status, 400);
  assert.equal(await count(h, "liora_owner_invitations"), 0);
  // Another browser cannot finish an enrollment it did not start.
  const code = await codeFor(paired.secret, h.clock.now);
  assert.equal((await h.browser().post("enroll/authenticator", { code })).status, 410);
  assert.equal((await browser.post("enroll/authenticator", { code })).status, 200);
});

test("forged or unverified passkeys cannot be enrolled", async () => {
  for (const forge of [{ origin: "https://evil.example" }, { rpId: "evil.example" }, { verified: false }]) {
    const h = await createHarness(), browser = h.browser();
    const { body } = await browser.post("enroll/begin", { invitation: INVITATION });
    const result = await browser.post("enroll/passkey", { credential: createPasskeyDevice().create(body.options, forge) });
    assert.deepEqual([result.status, result.body], [400, { error: "passkey_refused" }]);
  }
  const h = await createHarness(), browser = h.browser();
  const { body } = await browser.post("enroll/begin", { invitation: INVITATION });
  const other = { ...body.options, challenge: Buffer.alloc(32, 7).toString("base64url") };
  assert.equal((await browser.post("enroll/passkey", { credential: createPasskeyDevice().create(other) })).status, 410);
  for (const credential of [undefined, null, 5, {}, { response: {} }]) assert.equal((await browser.post("enroll/passkey", { credential })).status, 410);
});

test("unfinished enrollments expire, and restarting replaces them", async () => {
  const h = await createHarness(), browser = h.browser(), device = createPasskeyDevice();
  const first = (await browser.post("enroll/begin", { invitation: INVITATION })).body.options;
  const second = (await h.browser().post("enroll/begin", { invitation: INVITATION })).body.options;
  assert.equal(first.user.id, second.user.id);
  assert.equal((await browser.post("enroll/passkey", { credential: device.create(first) })).status, 410);
  const third = h.browser(), { options } = (await third.post("enroll/begin", { invitation: INVITATION })).body;
  h.clock.now += 300000;
  assert.equal((await third.post("enroll/passkey", { credential: device.create(options) })).status, 410);
  assert.equal(await count(h, "liora_owner_enrollments"), 1);
});

test("forged sign-ins are refused, and a passkey response works once", async () => {
  const h = await createHarness(), owner = await enroll(h);
  const forgeries = [{ origin: "https://evil.example" }, { rpId: "evil.example" }, { verified: false }, { tamper: true },
    { userHandle: Buffer.alloc(32).toString("base64url") }, { userHandle: undefined }];
  for (const forge of forgeries) {
    h.clock.now += 300000;
    const browser = h.browser(), result = await passkeyStep(browser, owner.device, "userHandle" in forge && forge.userHandle === undefined ? { userHandle: null } : forge);
    assert.deepEqual([result.status, result.body], [403, { error: "passkey_refused" }]);
    assert.equal(browser.cookies.size, 0);
  }
  h.clock.now += 300000;
  const browser = h.browser(), { body } = await browser.post("sign-in/options"), credential = owner.device.get(body.options);
  assert.equal((await browser.post("sign-in/passkey", { credential })).status, 200);
  assert.equal((await browser.post("sign-in/passkey", { credential })).status, 410);
  // A copied authenticator shows up as a counter that has gone backwards.
  assert.equal((await passkeyStep(h.browser(), owner.device, { count: 1 })).status, 403);
  assert.equal(await count(h, "liora_sessions"), 0);
});

test("a code works once, needs the passkey first, and cannot be raced", async () => {
  const h = await createHarness(), owner = await enroll(h);
  assert.equal((await h.browser().post("sign-in/code", { code: await codeFor(owner.secret, h.clock.now) })).status, 410);

  const [a, b] = [h.browser(), h.browser()];
  await passkeyStep(a, owner.device);
  await passkeyStep(b, owner.device);
  const code = await codeFor(owner.secret, h.clock.now);
  const results = await Promise.all([a, b].map(browser => browser.post("sign-in/code", { code }).then(r => r.status)));
  assert.deepEqual(results.sort(), [200, 400]);
  assert.equal(await count(h, "liora_sessions"), 1);
});

test("the code used to enroll cannot also sign in", async () => {
  const h = await createHarness(), owner = await enroll(h);
  h.clock.now -= 30000;
  const browser = h.browser();
  await passkeyStep(browser, owner.device);
  assert.equal((await browser.post("sign-in/code", { code: await codeFor(owner.secret, h.clock.now) })).status, 400);
});

test("the existing five-attempt limits hold, and strangers cannot use them up", async () => {
  const h = await createHarness(), owner = await enroll(h), browser = h.browser();
  for (let i = 0; i < 8; i += 1) assert.equal((await passkeyStep(h.browser(), createPasskeyDevice(), { userHandle: "x" })).status, 403);
  assert.equal(await count(h, "liora_auth_attempts"), 0);

  assert.equal((await passkeyStep(browser, owner.device)).status, 200);
  const statuses = [];
  for (let i = 0; i < 6; i += 1) statuses.push((await browser.post("sign-in/code", { code: "abcdef" })).status);
  assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
  for (let i = 0; i < 4; i += 1) assert.equal((await passkeyStep(h.browser(), owner.device)).status, 200);
  assert.equal((await passkeyStep(h.browser(), owner.device)).status, 429);
});

test("the authenticator step closes five minutes after the passkey", async () => {
  const h = await createHarness(), owner = await enroll(h), browser = h.browser();
  await passkeyStep(browser, owner.device);
  h.clock.now += 300000;
  assert.equal((await browser.post("sign-in/code", { code: await codeFor(owner.secret, h.clock.now) })).status, 410);
});

test("a new invitation replaces lost keys and closes every earlier way in", async () => {
  const h = await createHarness(), old = await enroll(h), { browser } = await signIn(h, old);
  h.clock.now += 30000;
  const halfway = h.browser();
  await passkeyStep(halfway, old.device);
  h.settings.LIORA_OWNER_INVITATION = "a-second-invitation-9876543210";
  assert.deepEqual((await h.browser().get("status")).body, { state: "sign_in", invited: true });

  const fresh = await enroll(h, { invitation: h.settings.LIORA_OWNER_INVITATION });
  assert.equal((await browser.get("status")).body.state, "sign_in");
  assert.equal((await passkeyStep(h.browser(), old.device)).status, 403);
  assert.equal((await halfway.post("sign-in/code", { code: await codeFor(old.secret, h.clock.now) })).status, 410);
  await signIn(h, fresh);
  assert.equal(await count(h, "liora_owner"), 1);
});

test("changing the invitation stops an enrollment already under way", async () => {
  const h = await createHarness(), browser = h.browser();
  const { body } = await browser.post("enroll/begin", { invitation: INVITATION });
  h.settings.LIORA_OWNER_INVITATION = "a-second-invitation-9876543210";
  assert.equal((await browser.post("enroll/passkey", { credential: createPasskeyDevice().create(body.options) })).status, 410);
});

test("changing the encryption secret closes sign-in until a new invitation", async () => {
  const h = await createHarness(), owner = await enroll(h), browser = h.browser();
  h.settings.LIORA_TOTP_KEY = "a-completely-different-secret-0123456789";
  await passkeyStep(browser, owner.device);
  assert.equal((await browser.post("sign-in/code", { code: await codeFor(owner.secret, h.clock.now) })).status, 503);
  h.settings.LIORA_OWNER_INVITATION = "a-second-invitation-9876543210";
  await signIn(h, await enroll(h, { invitation: h.settings.LIORA_OWNER_INVITATION }));
});

test("a disabled owner cannot be brought back by an invitation", async () => {
  const h = await createHarness(), browser = h.browser();
  await h.pool.pg.query("INSERT INTO liora_owner(id, user_handle, created_at) VALUES(1, decode(repeat('ab', 32), 'hex'), 0)");
  await h.pool.pg.query("UPDATE liora_owner SET status = 'disabled'");
  const { body } = await browser.post("enroll/begin", { invitation: INVITATION });
  const { body: paired } = await browser.post("enroll/passkey", { credential: createPasskeyDevice().create(body.options) });
  assert.equal((await browser.post("enroll/authenticator", { code: await codeFor(paired.secret, h.clock.now) })).status, 409);
  assert.equal(await count(h, "liora_passkeys") + await count(h, "liora_owner_invitations"), 0);
});

test("requests from other sites and unknown paths are refused", async () => {
  const h = await createHarness();
  for (const headers of [{ Origin: "https://evil.example" }, { Origin: "" }, { "Content-Type": "text/plain" }]) {
    assert.equal((await h.browser().post("enroll/begin", { invitation: INVITATION }, headers)).status, 403);
  }
  assert.equal((await h.browser().get("enroll/begin")).status, 503);
  assert.equal((await h.browser().post("anything")).status, 503);
});

test("database failures close the door and log no details", async () => {
  const h = await createHarness();
  h.pool.query = h.pool.connect = async () => { throw new Error("private details"); };
  for (const result of [await h.browser().get("status"), await h.browser().post("enroll/begin", { invitation: INVITATION })]) {
    assert.equal(result.status, 503);
    assert.equal(result.body, "Liora is not yet available.\n");
  }
  assert.equal(h.logs.length, 2);
  assert.doesNotMatch(JSON.stringify(h.logs), /private details/u);
});

test("the owner stays unnamed, and secrets are stored only encrypted or hashed", async () => {
  const h = await createHarness(), owner = await enroll(h);
  await signIn(h, owner);
  assert.deepEqual(owner.begun.body.options.user, { id: owner.begun.body.options.user.id, name: "Liora owner", displayName: "Liora owner" });
  assert.match(owner.paired.body.uri, /^otpauth:\/\/totp\/Liora:Owner\?/u);

  const { rows: columns } = await h.pool.pg.query(`SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name !~ '^liora_(member|billing)'`); // customers' own tables
  assert.ok(columns.length > 30);
  for (const { column_name: name } of columns) assert.doesNotMatch(name, /name|email|phone|address/u);
  const { rows: tables } = await h.pool.pg.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
  const secretHex = Buffer.from(decode(owner.secret)).toString("hex");
  for (const { table_name: table } of tables) {
    const dump = JSON.stringify((await h.pool.pg.query(`SELECT row_to_json(t)::text AS row FROM ${table} t`)).rows);
    for (const hidden of [INVITATION, owner.secret, secretHex]) assert.ok(!dump.includes(hidden), table);
  }
});
