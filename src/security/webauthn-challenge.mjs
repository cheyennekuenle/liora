/**
 * Liora-only WebAuthn challenge primitives.
 * No live credentials, routes or external dependencies.
 */

export const CHALLENGE_BYTES = 32;
export const CHALLENGE_LIFETIME_MS = 300000;

const PURPOSES = new Set([
  "passkey_registration",
  "passkey_assertion"
]);

function encode(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/u, "");
}

export function decodeChallenge(value) {
  if (typeof value !== "string" ||
      value.length !== 43 ||
      /[^A-Za-z0-9_-]/u.test(value)) {
    throw new TypeError("Invalid WebAuthn challenge");
  }

  const raw = atob(
    value.replace(/-/gu, "+")
      .replace(/_/gu, "/") + "="
  );

  const bytes = Uint8Array.from(
    raw, character => character.charCodeAt(0)
  );

  if (bytes.length !== CHALLENGE_BYTES ||
      encode(bytes) !== value) {
    throw new TypeError("Invalid WebAuthn challenge");
  }

  return bytes;
}

export async function hashChallenge(challenge) {
  const bytes = decodeChallenge(challenge);

  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", bytes)
  );

  return Array.from(
    digest, byte => byte.toString(16).padStart(2, "0")
  ).join("");
}

export async function createWebAuthnChallenge({
  purpose,
  nowMs = Date.now()
}) {
  if (!PURPOSES.has(purpose)) {
    throw new TypeError("Invalid challenge purpose");
  }

  if (!Number.isSafeInteger(nowMs) ||
      nowMs < 0 ||
      !Number.isSafeInteger(
        nowMs + CHALLENGE_LIFETIME_MS
      )) {
    throw new TypeError("Invalid challenge time");
  }

  const challenge = encode(
    crypto.getRandomValues(
      new Uint8Array(CHALLENGE_BYTES)
    )
  );

  return {
    challenge,
    challengeHash: await hashChallenge(challenge),
    ownerId: 1,
    purpose,
    createdAt: nowMs,
    expiresAt: nowMs + CHALLENGE_LIFETIME_MS
  };
}

/**
 * Validate a dedicated HTTPS origin.
 * RP ID must exactly equal the configured hostname.
 * Configuration must come from trusted server settings,
 * never a request Host or Origin header.
 */
export function validateRelyingParty({ rpId, origin }) {
  if (typeof rpId !== "string" ||
      typeof origin !== "string" ||
      rpId.length > 253 ||
      rpId !== rpId.toLowerCase()) {
    throw new TypeError("Invalid relying party");
  }

  const labels = rpId.split(".");

  if (labels.length < 2 ||
      labels.some(label =>
        !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u
          .test(label)
      ) ||
      !/[a-z]/u.test(labels[labels.length - 1])) {
    throw new TypeError("Invalid relying party");
  }

  const url = new URL(origin);

  if (url.protocol !== "https:" ||
      url.hostname !== rpId ||
      url.port !== "" ||
      url.username !== "" ||
      url.password !== "" ||
      origin !== `https://${rpId}` ||
      url.origin !== origin) {
    throw new TypeError("Invalid relying party origin");
  }

  return Object.freeze({
    rpId,
    origin,
    userVerification: "required"
  });
}
