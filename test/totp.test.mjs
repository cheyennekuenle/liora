import test from "node:test";
import assert from "node:assert/strict";

import {
  generateTotpSecret,
  encodeTotpSecret,
  totpCounter,
  generateTotpCode,
  verifyTotpCode
} from "../src/security/totp.mjs";

import {
  importLioraTotpKey,
  encryptTotpSecret,
  decryptTotpSecret
} from "../src/security/totp-secret-crypto.mjs";

const secret = new TextEncoder().encode(
  "12345678901234567890"
);

test("TOTP secrets contain 160 random bits", () => {
  const first = generateTotpSecret();
  const second = generateTotpSecret();

  assert.equal(first.length, 20);
  assert.equal(second.length, 20);
  assert.notDeepEqual(first, second);
});

test("Base32 encoding matches known reference", () => {
  assert.equal(
    encodeTotpSecret(secret),
    "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
  );
});

test("RFC 6238 SHA-1 reference vectors", async () => {
  const vectors = [
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"]
  ];

  for (const [seconds, expected] of vectors) {
    assert.equal(
      await generateTotpCode({
        secret,
        nowMs: seconds * 1000
      }),
      expected
    );
  }
});

test("TOTP uses 30-second counters", () => {
  assert.equal(totpCounter(0), 0);
  assert.equal(totpCounter(29999), 0);
  assert.equal(totpCounter(30000), 1);
  assert.equal(totpCounter(60000), 2);
});

test("valid current authenticator code is accepted", async () => {
  assert.equal(
    await verifyTotpCode({
      secret,
      code: "287082",
      nowMs: 59000
    }),
    1
  );
});

test("one-step clock drift is tolerated", async () => {
  for (const nowMs of [29000, 89000]) {
    assert.equal(
      await verifyTotpCode({
        secret,
        code: "287082",
        nowMs
      }),
      1
    );
  }
});

test("expired code outside tolerance is rejected", async () => {
  assert.equal(
    await verifyTotpCode({
      secret,
      code: "287082",
      nowMs: 120000
    }),
    null
  );
});

test("incorrect authenticator code is rejected", async () => {
  assert.equal(
    await verifyTotpCode({
      secret,
      code: "000000",
      nowMs: 59000
    }),
    null
  );
});

test("malformed codes are rejected", async () => {
  for (const code of [
    null, 287082, "", "12345", "1234567",
    "287082\n", " 287082", "abcdef",
    "１２３４５６"
  ]) {
    assert.equal(
      await verifyTotpCode({
        secret,
        code,
        nowMs: 59000
      }),
      null
    );
  }
});

test("previously consumed counters are rejected", async () => {
  for (const lastAcceptedCounter of [1, 2, 100]) {
    assert.equal(
      await verifyTotpCode({
        secret,
        code: "287082",
        nowMs: 59000,
        lastAcceptedCounter
      }),
      null
    );
  }
});

test("invalid times and secrets are rejected", async () => {
  for (const nowMs of [-1, NaN, Infinity, 1.5]) {
    await assert.rejects(
      generateTotpCode({ secret, nowMs })
    );
  }

  for (const invalid of [
    null, "secret", new Uint8Array(19),
    new Uint8Array(65)
  ]) {
    await assert.rejects(
      generateTotpCode({
        secret: invalid,
        nowMs: 59000
      })
    );
  }
});

test("invalid replay counters are rejected", async () => {
  for (const lastAcceptedCounter of [
    -2, NaN, Infinity, 1.5, "1"
  ]) {
    await assert.rejects(
      verifyTotpCode({
        secret,
        code: "287082",
        nowMs: 59000,
        lastAcceptedCounter
      })
    );
  }
});

test("Phase 2C encryption integrates with TOTP", async () => {
  const key = await importLioraTotpKey(
    crypto.getRandomValues(new Uint8Array(32))
  );

  const encrypted = await encryptTotpSecret({
    key,
    keyId: "test-key",
    ownerId: 1,
    secret
  });

  const decrypted = await decryptTotpSecret({
    key,
    ownerId: 1,
    ...encrypted
  });

  assert.equal(
    await generateTotpCode({
      secret: decrypted,
      nowMs: 59000
    }),
    "287082"
  );

  decrypted.fill(0);
});
