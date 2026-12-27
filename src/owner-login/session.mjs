/**
 * The signed session cookie issued by /owner-login. It lasts as long as the
 * owner's passkey session and is separate from it in name and in form.
 *
 * The signing key is derived from LIORA_TOTP_KEY and the login's own email and
 * password, so changing any of them ends every session. The cookie also names
 * the enrolled authenticator, so enrolling again ends them too.
 */
import { createHash, hkdfSync, timingSafeEqual, createHmac } from "node:crypto";
import { normalizeEmail } from "../billing/reconcile.mjs";
import { SESSION_MAX_AGE_SECONDS } from "../security/session-token.mjs";

export const LOGIN_COOKIE = "__Host-liora-owner-login";
const PASSWORD_MINIMUM = 16;
const VALUE = /^(\d{1,15})\.(\d{1,15})\.([A-Za-z0-9_-]{43})$/u;

const digest = text => createHash("sha256").update(text).digest();
const serverEnv = name => globalThis.Netlify?.env.get(name);

/** Null when anything is missing or weak, which keeps this login closed. */
export function loadLogin(env = serverEnv) {
  const email = normalizeEmail(env("LIORA_OWNER_LOGIN_EMAIL"));
  const password = env("LIORA_OWNER_LOGIN_PASSWORD") ?? "", secret = env("LIORA_TOTP_KEY")?.trim() ?? "";
  if (!email || password.length < PASSWORD_MINIMUM || password.length > 256 || secret.length < 32) return null;
  const emailDigest = digest(email), passwordDigest = digest(password);
  const info = Buffer.concat([Buffer.from("liora:owner-login:v1"), emailDigest, passwordDigest]);
  return {
    key: Buffer.from(hkdfSync("sha256", secret, "", info, 32)),
    /** Always compares both, so the answer's timing says nothing about either. */
    matches(givenEmail, givenPassword) {
      const emailMatches = timingSafeEqual(digest(normalizeEmail(givenEmail) ?? ""), emailDigest);
      const passwordMatches = timingSafeEqual(digest(typeof givenPassword === "string" ? givenPassword : ""), passwordDigest);
      return emailMatches && passwordMatches;
    }
  };
}

const sign = (key, payload) => createHmac("sha256", key).update(payload).digest("base64url");
const cookie = (value, seconds) => `${LOGIN_COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;

export function createLoginCookie(login, { now, enrolledAt }) {
  const payload = `${now}.${enrolledAt}`;
  return cookie(`${payload}.${sign(login.key, payload)}`, SESSION_MAX_AGE_SECONDS);
}
export const clearLoginCookie = () => cookie("", 0);

/** When this browser's session ends, or null when it has no valid one. */
export async function readLoginSession(request, db, now, env = serverEnv) {
  const found = (request.headers.get("cookie") ?? "").split(";")
    .map(part => part.trim()).filter(part => part.startsWith(`${LOGIN_COOKIE}=`));
  const parts = found.length === 1 ? VALUE.exec(found[0].slice(LOGIN_COOKIE.length + 1)) : null;
  const login = parts && loadLogin(env);
  if (!login) return null;
  const [, issued, enrolled, signature] = parts;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(login.key, `${issued}.${enrolled}`)))) return null;
  const expiresAt = Number(issued) + SESSION_MAX_AGE_SECONDS * 1000;
  if (Number(issued) > now || expiresAt <= now) return null;
  const owner = await db.prepare(`
    SELECT 1 AS found FROM liora_owner o JOIN liora_totp t ON t.owner_id = o.id
    WHERE o.status = 'active' AND t.revoked_at IS NULL AND t.enrolled_at = ?1
  `).bind(Number(enrolled)).first();
  return owner && { expiresAt };
}
