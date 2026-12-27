// The owner's separate login: email address, password and the authenticator already enrolled.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { generateSync } from "otplib";
import { createOwnerLogin } from "../src/owner-login/worker.mjs";
import { LOGIN_COOKIE } from "../src/owner-login/session.mjs";
import { loadOwnerConfig } from "../src/owner/config.mjs";
import { createSite } from "../test-support/member-fixture.mjs";
import { createHarness, createPasskeyDevice, INVITATION, ORIGIN } from "../test-support/owner-fixture.mjs";

const EMAIL = "owner@liora.example", PASSWORD = "a long private password";
const root = new URL("../", import.meta.url);
afterEach(() => { delete globalThis.Netlify; });

async function enroll(harness, invitation = INVITATION) {
  const browser = harness.browser(), device = createPasskeyDevice();
  const { body: { options } } = await browser.post("enroll/begin", { invitation });
  const { body: { secret } } = await browser.post("enroll/passkey", { credential: device.create(options) });
  await browser.post("enroll/authenticator", { code: generateSync({ secret, epoch: harness.clock.now / 1000 }) });
  harness.clock.now += 30000;
  return secret;
}

async function setUp({ deployContext = "production" } = {}) {
  const harness = await createHarness(), secret = await enroll(harness), { clock, settings } = harness;
  Object.assign(settings, { LIORA_OWNER_LOGIN_EMAIL: EMAIL, LIORA_OWNER_LOGIN_PASSWORD: PASSWORD });
  const env = name => settings[name];
  globalThis.Netlify = { env: { get: env } };
  const site = await createSite({ pool: harness.pool });
  const worker = createOwnerLogin({ now: () => clock.now, log: () => {}, read: name => readFile(new URL(`owner-login/public/${name}`, root)) });
  const fetchLogin = async request => worker.fetch(request, {
    config: await loadOwnerConfig({ env, siteUrl: "http://liora.example", deployContext }), env, openDatabase: () => harness.db
  });
  const code = () => generateSync({ secret, epoch: clock.now / 1000 });
  const signIn = async (details = {}, headers = {}) => {
    const response = await fetchLogin(new Request(`${ORIGIN}/owner-login`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD, code: code(), ...details })
    }));
    return { status: response.status, cookie: response.headers.get("set-cookie"), body: await response.text() };
  };
  /** A browser of the whole site, and one of the owner's API, holding the same cookie. */
  const holding = cookie => {
    const value = cookie.split(";")[0].slice(LOGIN_COOKIE.length + 1), browser = site.browser(), api = harness.browser();
    for (const each of [browser, api]) each.cookies.set(LOGIN_COOKIE, value);
    site.clock.now = clock.now;
    return { browser, api, value };
  };
  return { harness, site, clock, settings, code, signIn, holding, fetchLogin };
}

test("all three details open the app and the admin controls", async () => {
  const { signIn, holding, site, clock } = await setUp(), result = await signIn({ email: ` ${EMAIL.toUpperCase()} ` });
  assert.deepEqual([result.status, result.body], [200, '{"open":true}']);
  assert.match(result.cookie, /^__Host-liora-owner-login=\d+\.\d+\.[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600$/u);
  const { browser, api } = holding(result.cookie);
  for (const path of ["/universe/", "/administration/", "/members/administration.js", "/assets/js/app.js", "/api/vault/owner", "/api/administration/members", "/api/billing/owner/purchases"]) {
    assert.equal((await browser.get(path)).status, 200, path);
    assert.notEqual((await site.browser().get(path)).status, 200, path);
  }
  assert.deepEqual((await api.get("status")).body, { state: "open", expiresAt: clock.now + 3600000 });
  // It is the owner's session, not a customer's.
  assert.equal((await browser.get("/api/vault/member")).status, 401);
  assert.equal((await api.post("sign-out")).status, 200);
  assert.ok(!api.cookies.has(LOGIN_COOKIE));
});

test("one wrong or missing detail is refused, with the same answer each time", async () => {
  const { signIn, clock } = await setUp();
  const wrong = [{ email: "other@liora.example" }, { email: null }, { password: "another long password" }, { password: "" }, { code: "000000" }, { code: "" }, { code: 123456 }];
  for (const details of wrong) {
    assert.deepEqual(await signIn(details), { status: 403, cookie: null, body: '{"error":"refused"}' }, JSON.stringify(details));
    clock.now += 300000;
  }
  assert.equal((await signIn({}, { Origin: "https://elsewhere.example" })).status, 403);
  assert.equal((await signIn()).status, 200);
});

test("a code works once, and five tries close the door for five minutes", async () => {
  const { signIn, clock } = await setUp();
  assert.equal((await signIn()).status, 200);
  assert.equal((await signIn()).status, 403);
  for (let n = 0; n < 3; n += 1) await signIn({ code: "000000" });
  clock.now += 60000;
  assert.equal((await signIn()).status, 403);
  clock.now += 300000;
  // Someone without the password cannot use up the owner's tries.
  for (let n = 0; n < 8; n += 1) await signIn({ password: "a wrong long password" });
  assert.equal((await signIn()).status, 200);
});

test("a session ends after an hour, and a changed cookie or credential ends it at once", async () => {
  const { signIn, holding, clock, settings, harness, site } = await setUp(), { cookie } = await signIn();
  const { browser, value } = holding(cookie), open = async () => (await browser.get("/administration/")).status === 200;
  assert.ok(await open());
  const [issued, enrolled, signature] = value.split(".");
  for (const forged of [`${Number(issued) + 1}.${enrolled}.${signature}`, `${issued}.${enrolled}.${"A".repeat(43)}`, `${issued}.${enrolled}.`, "", "A".repeat(43)]) {
    browser.cookies.set(LOGIN_COOKIE, forged);
    assert.ok(!await open(), forged);
  }
  browser.cookies.set(LOGIN_COOKIE, value);
  for (const [name, changed] of [["LIORA_OWNER_LOGIN_PASSWORD", "a different password"], ["LIORA_OWNER_LOGIN_EMAIL", "new@liora.example"], ["LIORA_OWNER_LOGIN_PASSWORD", undefined]]) {
    const before = settings[name];
    settings[name] = changed;
    assert.ok(!await open(), name);
    settings[name] = before;
  }
  site.clock.now = clock.now + 3599999;
  assert.ok(await open());
  site.clock.now += 1;
  assert.ok(!await open());
  // Enrolling again at /owner/ closes every earlier way in.
  site.clock.now = clock.now;
  assert.ok(await open());
  settings.LIORA_OWNER_INVITATION = "a-second-invitation-9876543210";
  await enroll(harness, settings.LIORA_OWNER_INVITATION);
  site.clock.now = clock.now;
  assert.ok(!await open());
});

test("previews and missing or weak settings keep this login closed", async () => {
  assert.deepEqual(await (await setUp({ deployContext: "deploy-preview" })).signIn(), { status: 503, cookie: null, body: '{"error":"elsewhere"}' });
  const { signIn, settings } = await setUp();
  for (const [name, value] of [["LIORA_OWNER_LOGIN_EMAIL", undefined], ["LIORA_OWNER_LOGIN_PASSWORD", undefined], ["LIORA_OWNER_LOGIN_PASSWORD", "short"], ["LIORA_TOTP_KEY", undefined]]) {
    const before = settings[name];
    settings[name] = value;
    assert.deepEqual(await signIn({ password: value ?? "" }), { status: 503, cookie: null, body: '{"error":"closed"}' }, name);
    settings[name] = before;
  }
});

test("the page is protected, and no other page links to it", async () => {
  const { fetchLogin } = await setUp();
  for (const path of ["/owner-login", "/owner-login/", "/owner-login/login.js"]) {
    const { status, headers } = await fetchLogin(new Request(ORIGIN + path));
    assert.equal(status, 200, path);
    assert.match(headers.get("content-security-policy"), /default-src 'none'; script-src 'self'; .*frame-ancestors 'none'$/u);
    assert.deepEqual([headers.get("cache-control"), headers.get("x-robots-tag")], ["no-store", "noindex, nofollow"]);
  }
  for (const path of ["/owner-login/index.html", "/owner-login/../package.json", "/owner-login/x"]) assert.equal((await fetchLogin(new Request(ORIGIN + path))).status, 503, path);
  for (const folder of ["site/", "members/public/", "owner/public/", "design-preview/public/"]) {
    for (const name of (await readdir(new URL(folder, root), { recursive: true })).filter(file => /\.(?:html|js)$/u.test(file))) {
      assert.ok(!(await readFile(new URL(folder + name, root), "utf8")).includes("owner-login"), folder + name);
    }
  }
});
