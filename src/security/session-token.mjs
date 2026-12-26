/**
 * Liora Phase 2A — opaque browser-session token primitives.
 * Not an authenticator: no session is issued or accepted by the Worker yet.
 */
export const SESSION_COOKIE_NAME = "__Host-liora-session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60;

const TOKEN_BYTES = 32;
const TOKEN_LENGTH = 43;
const MAX_COOKIE_HEADER_LENGTH = 8192;
// 32 bytes encode to 43 unpadded base64url characters.
// The final character must have two zero pad bits.
const CANONICAL_TOKEN = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u;

export function isSessionToken(value) {
  return typeof value === "string" &&
    value.length === TOKEN_LENGTH &&
    CANONICAL_TOKEN.test(value);
}

/** Cryptographically random, opaque identifier; contains no identity details. */
export function createSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

/** Hash a high-entropy session token before storing or looking it up server-side. */
export async function hashSessionToken(token) {
  if (!isSessionToken(token)) throw new TypeError("Invalid session token");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), octet => octet.toString(16).padStart(2, "0")).join("");
}

/**
 * Only read the Liora cookie. Reject missing, malformed or duplicate names,
 * including ambiguous formatting. Never accept a token from URL or request body.
 */
export function readSessionCookie(cookieHeader) {
  if (typeof cookieHeader !== "string" || cookieHeader.length > MAX_COOKIE_HEADER_LENGTH) return null;

  let found = false;
  let token = null;
  for (const rawPart of cookieHeader.split(";")) {
    const part = rawPart.trim();
    const equals = part.indexOf("=");
    const candidateName = (equals === -1 ? part : part.slice(0, equals)).trim();
    if (candidateName !== SESSION_COOKIE_NAME) continue;
    if (found || equals === -1 || part.slice(0, equals) !== SESSION_COOKIE_NAME) return null;
    found = true;
    token = part.slice(equals + 1);
    if (!isSessionToken(token)) return null;
  }
  return found ? token : null;
}

/** Call only after a verified authentication event and successful session-store write. */
export function createSessionCookie(token) {
  if (!isSessionToken(token)) throw new TypeError("Invalid session token");
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
}

/** Future logout must also revoke the matching server-side session. */
export function clearSessionCookie() {
  return `${SESSION_COOKIE_NAME}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
}
