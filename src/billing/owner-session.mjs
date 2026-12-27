/**
 * Recognises the owner from Liora's existing session store. Read-only: it
 * reuses the protected cookie parser and digest, and cannot create a session.
 */
import { readLoginSession } from "../owner-login/session.mjs";
import { hashSessionToken, readSessionCookie } from "../security/session-token.mjs";

const OWNER_SESSION_SQL = `
SELECT 1 AS found
FROM liora_sessions s
JOIN liora_owner o ON o.id = s.owner_id
JOIN liora_passkeys p ON p.credential_id = s.credential_id AND p.owner_id = o.id
JOIN liora_totp t ON t.owner_id = o.id
WHERE s.token_hash = ?1 AND s.revoked_at IS NULL
  AND s.issued_at <= ?2 AND s.expires_at > ?2
  AND o.status = 'active' AND p.revoked_at IS NULL AND t.revoked_at IS NULL
`;

export async function isOwnerSession(request, db, now) {
  const token = readSessionCookie(request.headers.get("cookie"));
  if (token && (await db.prepare(OWNER_SESSION_SQL).bind(await hashSessionToken(token), now).first()) !== null) return true;
  // The owner's separate login at /owner-login has its own signed cookie.
  return (await readLoginSession(request, db, now)) !== null;
}
