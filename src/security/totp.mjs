/**
 * Liora-only RFC 6238 authenticator primitives.
 * No routes, credentials, database writes or deployment.
 */
const PERIOD = 30;
const DIGITS = 6;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function assertSecret(secret) {
  if (!(secret instanceof Uint8Array) ||
      secret.byteLength < 20 ||
      secret.byteLength > 64) {
    throw new TypeError("Invalid authenticator secret");
  }
}

export function generateTotpSecret() {
  return crypto.getRandomValues(new Uint8Array(20));
}

export function encodeTotpSecret(secret) {
  assertSecret(secret);

  let buffer = 0;
  let bits = 0;
  let output = "";

  for (const byte of secret) {
    buffer = (buffer << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      bits -= 5;
      output += BASE32[(buffer >>> bits) & 31];
    }

    buffer &= (1 << bits) - 1;
  }

  if (bits > 0) {
    output += BASE32[(buffer << (5 - bits)) & 31];
  }

  return output;
}

export function totpCounter(nowMs = Date.now()) {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
    throw new TypeError("Invalid authenticator time");
  }

  return Math.floor(nowMs / (PERIOD * 1000));
}

async function importSigningKey(secret) {
  assertSecret(secret);

  return crypto.subtle.importKey(
    "raw",
    new Uint8Array(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
}

async function codeForCounter(key, counter) {
  if (!Number.isSafeInteger(counter) || counter < 0) {
    throw new TypeError("Invalid authenticator counter");
  }

  const message = new Uint8Array(8);
  new DataView(message.buffer).setBigUint64(
    0, BigInt(counter), false
  );

  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, message)
  );

  const offset = mac[mac.length - 1] & 15;

  const value = (
    ((mac[offset] & 127) << 24) |
    (mac[offset + 1] << 16) |
    (mac[offset + 2] << 8) |
    mac[offset + 3]
  );

  return String(value % (10 ** DIGITS))
    .padStart(DIGITS, "0");
}

export async function generateTotpCode({
  secret,
  nowMs = Date.now()
}) {
  const counter = totpCounter(nowMs);
  const key = await importSigningKey(secret);

  return codeForCounter(key, counter);
}

function equalCode(a, b) {
  let difference = 0;

  for (let i = 0; i < DIGITS; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }

  return difference === 0;
}

/**
 * Returns a matched counter or null.
 * The caller must atomically consume the counter before
 * authorizing a session. This module is not a replay ledger.
 */
export async function verifyTotpCode({
  secret,
  code,
  nowMs = Date.now(),
  lastAcceptedCounter = -1
}) {
  assertSecret(secret);

  if (typeof code !== "string" ||
      code.length !== DIGITS ||
      /[^0-9]/u.test(code)) {
    return null;
  }

  if (!Number.isSafeInteger(lastAcceptedCounter) ||
      lastAcceptedCounter < -1) {
    throw new TypeError("Invalid replay counter");
  }

  const current = totpCounter(nowMs);
  const key = await importSigningKey(secret);
  let matched = null;

  // Fixed one-step clock tolerance in either direction.
  for (const delta of [-1, 0, 1]) {
    const candidate = current + delta;

    // Preserve three HMAC operations even at epoch zero.
    const expected = await codeForCounter(
      key, Math.max(0, candidate)
    );

    const equal = equalCode(code, expected);

    if (equal &&
        candidate >= 0 &&
        candidate > lastAcceptedCounter) {
      matched = candidate;
    }
  }

  return matched;
}
