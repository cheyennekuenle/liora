/**
 * Liora-only AES-256-GCM primitives for authenticator secrets.
 * No persistent key, environment binding or live credential is created here.
 * The Worker does not call this module until the authentication path is ready.
 */
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const SECRET_MIN_BYTES = 20;
const SECRET_MAX_BYTES = 64;
const contextEncoder = new TextEncoder();

function isKeyId(value) {
  return typeof value === "string" && value.length >= 1 && value.length <= 64 &&
    /^[A-Za-z0-9]/u.test(value) && !/[^A-Za-z0-9_-]/u.test(value);
}

function assertKey(key) {
  if (typeof CryptoKey === "undefined" || !(key instanceof CryptoKey) ||
      key.type !== "secret" || key.extractable ||
      key.algorithm.name !== "AES-GCM" || key.algorithm.length !== KEY_BYTES * 8 ||
      !key.usages.includes("encrypt") || !key.usages.includes("decrypt")) {
    throw new TypeError("Invalid Liora encryption key");
  }
}

function assertContext(keyId, ownerId) {
  if (!isKeyId(keyId) || ownerId !== 1) {
    throw new TypeError("Invalid Liora encryption context");
  }
}

function assertSecret(secret) {
  if (!(secret instanceof Uint8Array) ||
      secret.byteLength < SECRET_MIN_BYTES || secret.byteLength > SECRET_MAX_BYTES) {
    throw new TypeError("Invalid authenticator secret");
  }
}

function aad(keyId, ownerId) {
  return contextEncoder.encode(`liora:totp:v1:owner:${ownerId}:key:${keyId}`);
}

/** Import exactly 32 raw key bytes from a future dedicated secret provider. */
export async function importLioraTotpKey(rawKey) {
  if (!(rawKey instanceof Uint8Array) || rawKey.byteLength !== KEY_BYTES) {
    throw new TypeError("Invalid Liora encryption key material");
  }
  return crypto.subtle.importKey(
    "raw",
    new Uint8Array(rawKey),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/** Fresh 96-bit random nonce; the caller cannot supply or reuse a nonce. */
export async function encryptTotpSecret({ key, keyId, ownerId, secret }) {
  assertKey(key);
  assertContext(keyId, ownerId);
  assertSecret(secret);

  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: aad(keyId, ownerId), tagLength: 128 },
    key,
    new Uint8Array(secret)
  );

  return { keyId, nonce, secretCiphertext: new Uint8Array(encrypted) };
}

/** Reject malformed or unauthenticated data without disclosing its contents. */
export async function decryptTotpSecret({ key, keyId, ownerId, nonce, secretCiphertext }) {
  assertKey(key);
  assertContext(keyId, ownerId);

  if (!(nonce instanceof Uint8Array) || nonce.byteLength !== NONCE_BYTES ||
      !(secretCiphertext instanceof Uint8Array) ||
      secretCiphertext.byteLength < SECRET_MIN_BYTES + TAG_BYTES ||
      secretCiphertext.byteLength > SECRET_MAX_BYTES + TAG_BYTES) {
    throw new Error("Authenticator secret unavailable");
  }

  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(nonce), additionalData: aad(keyId, ownerId), tagLength: 128 },
      key,
      new Uint8Array(secretCiphertext)
    );
    const secret = new Uint8Array(plaintext);
    assertSecret(secret);
    return secret;
  } catch {
    throw new Error("Authenticator secret unavailable");
  }
}
