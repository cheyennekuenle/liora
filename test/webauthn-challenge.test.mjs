import test from "node:test";
import assert from "node:assert/strict";

import {
  createWebAuthnChallenge,
  decodeChallenge,
  hashChallenge,
  validateRelyingParty
} from "../src/security/webauthn-challenge.mjs";

const NOW = 1700000000000;

test("WebAuthn challenge contains 256 random bits", async () => {
  const result = await createWebAuthnChallenge({
    purpose: "passkey_registration",
    nowMs: NOW
  });

  assert.equal(result.challenge.length, 43);
  assert.equal(
    decodeChallenge(result.challenge).length, 32
  );
});

test("independent challenges are unique", async () => {
  const results = await Promise.all(
    Array.from({ length: 32 }, () =>
      createWebAuthnChallenge({
        purpose: "passkey_assertion"
      })
    )
  );

  assert.equal(
    new Set(results.map(r => r.challenge)).size,
    32
  );
});

test("challenge digest matches SHA-256 reference", async () => {
  assert.equal(
    await hashChallenge("A".repeat(43)),
    "66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925"
  );
});

test("challenge digest is canonical lowercase hex", async () => {
  const result = await createWebAuthnChallenge({
    purpose: "passkey_assertion"
  });

  assert.match(result.challengeHash, /^[0-9a-f]{64}$/u);

  assert.equal(
    await hashChallenge(result.challenge),
    result.challengeHash
  );
});

test("challenge belongs only to owner one", async () => {
  const result = await createWebAuthnChallenge({
    purpose: "passkey_registration",
    ownerId: 2
  });

  assert.equal(result.ownerId, 1);
});

test("challenge expiration is five minutes", async () => {
  const result = await createWebAuthnChallenge({
    purpose: "passkey_assertion",
    nowMs: NOW
  });

  assert.equal(result.createdAt, NOW);
  assert.equal(result.expiresAt, NOW + 300000);
});

test("unsupported challenge purposes are rejected", async () => {
  for (const purpose of [
    null, "", "login", "totp_enrollment",
    "totp_continuation"
  ]) {
    await assert.rejects(
      createWebAuthnChallenge({ purpose })
    );
  }
});

test("invalid challenge timestamps are rejected", async () => {
  for (const nowMs of [
    -1, NaN, Infinity, 1.5,
    Number.MAX_SAFE_INTEGER
  ]) {
    await assert.rejects(
      createWebAuthnChallenge({
        purpose: "passkey_assertion",
        nowMs
      })
    );
  }
});

test("malformed and noncanonical challenges are rejected", () => {
  for (const value of [
    null, "", "A".repeat(42),
    "A".repeat(44),
    "A".repeat(42) + "=",
    "A".repeat(42) + "B",
    "A".repeat(42) + "\n"
  ]) {
    assert.throws(() => decodeChallenge(value));
  }
});

test("dedicated HTTPS relying party requires user verification", () => {
  const result = validateRelyingParty({
    rpId: "liora.example.com",
    origin: "https://liora.example.com"
  });

  assert.equal(result.rpId, "liora.example.com");
  assert.equal(result.userVerification, "required");
  assert.ok(Object.isFrozen(result));
});

test("unsafe and mismatched origins are rejected", () => {
  for (const origin of [
    "http://liora.example.com",
    "https://example.com",
    "https://other.example.com",
    "https://liora.example.com.evil.example",
    "https://liora.example.com/path",
    "https://liora.example.com/",
    "https://liora.example.com?x=1",
    "https://liora.example.com#fragment",
    "https://liora.example.com:8443",
    "https://user@liora.example.com"
  ]) {
    assert.throws(() => validateRelyingParty({
      rpId: "liora.example.com",
      origin
    }));
  }
});

test("invalid relying party hostnames are rejected", () => {
  for (const rpId of [
    "", "localhost", "127.0.0.1",
    "*.example.com", "-liora.example.com",
    "liora..example.com",
    "LIORA.example.com",
    "liora.example.com."
  ]) {
    assert.throws(() => validateRelyingParty({
      rpId,
      origin: `https://${rpId}`
    }));
  }
});
