/**
 * Trusted server settings for the owner's sign-in. Nothing here comes from a
 * request. Anything missing or malformed keeps the owner's door closed.
 */
import { importLioraTotpKey } from "../security/totp-secret-crypto.mjs";
import { validateRelyingParty } from "../security/webauthn-challenge.mjs";

const encoder = new TextEncoder();

export async function hashInvitation(code) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`liora:owner-invitation:v1:${code}`));
  return Buffer.from(digest).toString("hex");
}

/** Short or repetitive values are refused, because a guess would claim Liora. */
function strongText(value, minimum) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length >= minimum && text.length <= 256 && new Set(text).size >= 10 ? text : null;
}

/** Turns the owner's long random secret into the exact key the encryption needs. */
async function loadKey(value) {
  const text = strongText(value, 32);
  if (!text) return null;
  const material = await crypto.subtle.importKey("raw", encoder.encode(text), "HKDF", false, ["deriveBits"]);
  const derive = async (purpose, bits) => new Uint8Array(await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: encoder.encode(purpose) }, material, bits
  ));
  return {
    key: await importLioraTotpKey(await derive("liora:totp-key:v1", 256)),
    // Says which secret was used without revealing anything about it.
    keyId: Buffer.from(await derive("liora:totp-key-id:v1", 64)).toString("hex")
  };
}

/**
 * Passkeys belong to one address for good, so only the production site at its
 * main address takes part. Previews use a copy of the data and stay closed.
 */
export async function loadOwnerConfig({ env, siteUrl, deployContext }) {
  if (deployContext !== "production") return { live: false };
  const { hostname } = new URL(siteUrl);
  const invitation = strongText(env("LIORA_OWNER_INVITATION"), 24);
  return {
    live: true,
    rp: validateRelyingParty({ rpId: hostname, origin: `https://${hostname}` }),
    totp: await loadKey(env("LIORA_TOTP_KEY")),
    invitationHash: invitation && await hashInvitation(invitation)
  };
}
