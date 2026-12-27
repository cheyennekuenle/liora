/**
 * Trusted server settings for customer accounts and encrypted storage.
 * Nothing here comes from a request. Anything missing or weak stays closed.
 */
import { validateRelyingParty } from "../security/webauthn-challenge.mjs";
import { normalizeEmail } from "../billing/reconcile.mjs";

const encoder = new TextEncoder();

/** Turns one long random secret into a separate key for each purpose. */
export async function loadDataKeys(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < 32 || text.length > 256 || new Set(text).size < 10) return null;
  const material = await crypto.subtle.importKey("raw", encoder.encode(text), "HKDF", false, ["deriveKey", "deriveBits"]);
  const from = purpose => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: encoder.encode(`liora:data:v1:${purpose}`) });
  const encryption = purpose => crypto.subtle.deriveKey(from(purpose), material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return Object.freeze({
    vault: await encryption("vault"),
    email: await encryption("email"),
    totp: await encryption("totp"),
    lookup: await crypto.subtle.deriveKey(from("lookup"), material, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]),
    // Says which secret was used without revealing anything about it.
    keyId: Buffer.from(await crypto.subtle.deriveBits(from("key-id"), material, 64)).toString("hex")
  });
}

/** The sender must be an address already verified in the owner's Brevo account. */
function loadMail(env) {
  const apiKey = env("LIORA_BREVO_API_KEY")?.trim() ?? "", from = normalizeEmail(env("LIORA_EMAIL_FROM"));
  return /^xkeysib-[A-Za-z0-9-]{20,200}$/u.test(apiKey) && from ? Object.freeze({ apiKey, from }) : null;
}

/**
 * Passkeys belong to one address for good, so only the production site takes
 * part, exactly as for the owner. Previews use a copy of the data and stay closed.
 */
export async function loadMemberConfig({ env, siteUrl, deployContext }) {
  if (deployContext !== "production") return { live: false, keys: null, mail: null };
  const { hostname } = new URL(siteUrl);
  return {
    live: true,
    rp: validateRelyingParty({ rpId: hostname, origin: `https://${hostname}` }),
    keys: await loadDataKeys(env("LIORA_DATA_KEY")),
    mail: loadMail(env)
  };
}
