/** Proof that a signed-in customer controls the purchasing email. */
import { normalizeEmail } from "./reconcile.mjs";
import { reply } from "./http.mjs";

const CODE_LIFETIME_MS = 600000;
const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ0123456789"; // 32 symbols, 5 bits each
const CODE_LENGTH = 10;

function createCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, byte => ALPHABET[byte & 31]).join("");
}

async function hashCode(codeId, code) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`liora:claim:v1:${codeId}:${code}`));
  return Array.from(new Uint8Array(digest), octet => octet.toString(16).padStart(2, "0")).join("");
}

function sameHash(a, b) {
  let difference = a.length ^ b.length;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

/** The answer is identical whether or not the email bought a membership. */
export async function startClaim(body, accountId, { store, now, sendClaimCode, waitUntil, log }) {
  const email = normalizeEmail(body.email);
  if (!email) return reply(400, { error: "invalid_email" });

  const codeId = crypto.randomUUID();
  const code = createCode();
  const reserved = await store.createClaimCode({
    codeId, accountId, email, codeHash: await hashCode(codeId, code), now, lifetimeMs: CODE_LIFETIME_MS
  });
  if (!reserved) return reply(429, { error: "too_many_codes" });

  waitUntil((async () => {
    try {
      if (await store.hasClaimable(email)) await sendClaimCode({ to: email, code });
    } catch {
      log("billing_claim_email_failed", {});
    }
  })());
  return reply(202, { sent: true });
}

export async function confirmClaim(body, accountId, { store, now }) {
  const code = typeof body.code === "string" ? body.code.replace(/[\s-]/gu, "").toUpperCase() : "";
  const pending = await store.reserveCodeAttempt(accountId, now);
  if (!pending || !sameHash(await hashCode(pending.codeId, code), pending.codeHash)) {
    return reply(400, { error: "invalid_code" });
  }
  const claimed = await store.claimWithCode(pending.codeId, now);
  return claimed > 0 ? reply(200, { claimed }) : reply(409, { error: "already_claimed" });
}
