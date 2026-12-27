/** The customer's session cookie. Separate from the owner's in name and in store. */
import { clearStepCookie, readStepCookie, stepCookie } from "../owner/cookies.mjs";
import { hashSessionToken } from "../security/session-token.mjs";
import { SESSION_LIFETIME_MS } from "./store.mjs";

export const MEMBER_COOKIE = "__Host-liora-member";
export const memberCookie = token => stepCookie(MEMBER_COOKIE, token, SESSION_LIFETIME_MS / 1000);
export const clearMemberCookie = () => clearStepCookie(MEMBER_COOKIE);

export async function readMemberSession(request, store, now) {
  const token = readStepCookie(request, MEMBER_COOKIE);
  if (!token) return null;
  const sessionHash = await hashSessionToken(token);
  const row = await store.findSession(sessionHash, now);
  return row && { accountId: row.account_id, expiresAt: row.expires_at, email: { nonce: row.email_nonce, ciphertext: row.email_ciphertext }, sessionHash };
}
