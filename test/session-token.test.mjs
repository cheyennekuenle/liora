import test from "node:test";
import assert from "node:assert/strict";
import {
  SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS, isSessionToken,
  createSessionToken, hashSessionToken, readSessionCookie,
  createSessionCookie, clearSessionCookie,
} from "../src/security/session-token.mjs";
import worker from "../src/index.mjs";

test("session tokens are 256-bit canonical opaque base64url identifiers", () => {
  const tokens = new Set(Array.from({ length: 128 }, () => createSessionToken()));
  assert.equal(tokens.size, 128);
  for (const token of tokens) {
    assert.equal(isSessionToken(token), true);
    assert.equal(Buffer.from(token, "base64url").length, 32);
    assert.equal(Buffer.from(token, "base64url").toString("base64url"), token);
  }
});

test("reject invalid, padded, non-canonical and injected token values", () => {
  const valid = createSessionToken();
  for (const input of [null, undefined, 5, {}, "", valid + "=", valid + "\n",
    valid.slice(0, 42), valid.slice(0, 42) + "B", "a".repeat(42) + "+",
    valid + "; Domain=other.example", valid + "\r\nX-Test: injected"]) {
    assert.equal(isSessionToken(input), false);
    assert.throws(() => createSessionCookie(input), TypeError);
  }
});

test("server-side token digest is stable, distinct and does not store token itself", async () => {
  const a = createSessionToken(), b = createSessionToken();
  const ha = await hashSessionToken(a), hb = await hashSessionToken(b);
  assert.match(ha, /^[a-f0-9]{64}$/);
  assert.equal(await hashSessionToken(a), ha);
  assert.notEqual(ha, hb);
  assert.notEqual(ha, a);
  await assert.rejects(hashSessionToken("invalid"), TypeError);
});

test("only Liora's host cookie can supply a browser session token", () => {
  const token = createSessionToken();
  assert.equal(readSessionCookie(`preferences=light; ${SESSION_COOKIE_NAME}=${token}; other=data`), token);
  assert.equal(readSessionCookie(`__Host-other-session=${token}`), null);
  assert.equal(readSessionCookie(`liora-session=${token}`), null);
  assert.equal(readSessionCookie(null), null);
});

test("duplicate or ambiguous Liora cookies fail closed", () => {
  const token = createSessionToken();
  const field = `${SESSION_COOKIE_NAME}=${token}`;
  for (const header of [`${field}; ${field}`, `${field}; ${SESSION_COOKIE_NAME}=bad`,
    `${SESSION_COOKIE_NAME}; ${field}`, `${SESSION_COOKIE_NAME} =${token}`,
    `${SESSION_COOKIE_NAME}="\${token}"`, `${field}; ${SESSION_COOKIE_NAME}=`]) {
    assert.equal(readSessionCookie(header), null);
  }
});

test("oversized cookie header and malformed token are rejected", () => {
  const token = createSessionToken();
  assert.equal(readSessionCookie(`x=${"a".repeat(8193)}; ${SESSION_COOKIE_NAME}=${token}`), null);
  assert.equal(readSessionCookie(`${SESSION_COOKIE_NAME}=bad`), null);
});

test("issued cookie is host-only, secure, HttpOnly, same-site and bounded", () => {
  const token = createSessionToken();
  const cookie = createSessionCookie(token);
  assert.equal(SESSION_MAX_AGE_SECONDS, 3600);
  assert.equal(cookie, `${SESSION_COOKIE_NAME}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600`);
  assert.ok(!/Domain=/iu.test(cookie));
  assert.equal(readSessionCookie(cookie.split(";")[0]), token);
});

test("logout cookie deletion keeps matching scope", () => {
  assert.equal(clearSessionCookie(), `${SESSION_COOKIE_NAME}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`);
});

test("even a well-formed generated cookie cannot open the Phase 1 Worker", async () => {
  const token = createSessionToken();
  const response = await worker.fetch(new Request("https://liora.invalid/api/tasks", {
    headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` }
  }));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Set-Cookie"), null);
});
