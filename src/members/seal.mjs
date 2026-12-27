/**
 * AES-256-GCM for customer data. `context` names exactly what is encrypted and
 * whose it is, so a value moved to another row or account will not open.
 */
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export async function seal(key, context, bytes) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: encoder.encode(context), tagLength: 128 }, key, bytes
  );
  return { nonce, ciphertext: new Uint8Array(ciphertext) };
}

/** Throws one plain error for anything altered, misplaced or unreadable. */
export async function unseal(key, context, { nonce, ciphertext }) {
  try {
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(nonce), additionalData: encoder.encode(context), tagLength: 128 },
      key, new Uint8Array(ciphertext)
    ));
  } catch {
    throw new Error("Encrypted value unavailable");
  }
}

export const sealText = (key, context, text) => seal(key, context, encoder.encode(text));
export const unsealText = async (key, context, sealed) => decoder.decode(await unseal(key, context, sealed));

/** A lookup value that means nothing without the key. */
export async function keyedDigest(key, text) {
  return Buffer.from(await crypto.subtle.sign("HMAC", key, encoder.encode(text))).toString("hex");
}
