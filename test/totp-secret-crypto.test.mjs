import test from "node:test";
import assert from "node:assert/strict";
import { importLioraTotpKey, encryptTotpSecret, decryptTotpSecret } from "../src/security/totp-secret-crypto.mjs";
import worker from "../src/index.mjs";

const randomBytes = n => crypto.getRandomValues(new Uint8Array(n));
async function fixture() {
  const key = await importLioraTotpKey(randomBytes(32));
  const secret = randomBytes(20);
  const context = { key, keyId: "liora-test-v1", ownerId: 1 };
  const record = await encryptTotpSecret({ ...context, secret });
  return { key, secret, context, record };
}

test("AES-256 key is non-extractable and limited to encryption/decryption", async () => {
  const { key } = await fixture();
  assert.equal(key.algorithm.name, "AES-GCM");
  assert.equal(key.algorithm.length, 256);
  assert.equal(key.extractable, false);
  assert.deepEqual([...key.usages].sort(), ["decrypt", "encrypt"]);
  await assert.rejects(crypto.subtle.exportKey("raw", key));
});

test("reject invalid key material and other key lengths", async () => {
  for (const material of [null, "test", new Uint8Array(16), new Uint8Array(31), new Uint8Array(33), new Uint8Array(64)]) {
    await assert.rejects(importLioraTotpKey(material), /Invalid Liora encryption key material/);
  }
});

test("round trip returns same bytes with 96-bit nonce and 128-bit tag", async () => {
  const { context, record, secret } = await fixture();
  assert.equal(record.nonce.byteLength, 12);
  assert.equal(record.secretCiphertext.byteLength, secret.byteLength + 16);
  assert.deepEqual(Object.keys(record).sort(), ["keyId", "nonce", "secretCiphertext"]);
  assert.deepEqual(await decryptTotpSecret({ ...context, ...record }), secret);
});

test("re-encryption uses independent random nonces and ciphertexts", async () => {
  const { context, secret, record } = await fixture();
  const next = await encryptTotpSecret({ ...context, secret });
  assert.notDeepEqual(next.nonce, record.nonce);
  assert.notDeepEqual(next.secretCiphertext, record.secretCiphertext);
});

test("tampered ciphertext is rejected", async () => {
  const { context, record } = await fixture();
  const corrupted = new Uint8Array(record.secretCiphertext);
  corrupted[0] ^= 1;
  await assert.rejects(decryptTotpSecret({ ...context, ...record, secretCiphertext: corrupted }), /Authenticator secret unavailable/);
});

test("tampered authentication tag is rejected", async () => {
  const { context, record } = await fixture();
  const corrupted = new Uint8Array(record.secretCiphertext);
  corrupted[corrupted.length - 1] ^= 1;
  await assert.rejects(decryptTotpSecret({ ...context, ...record, secretCiphertext: corrupted }), /Authenticator secret unavailable/);
});

test("changed nonce is rejected", async () => {
  const { context, record } = await fixture();
  const nonce = new Uint8Array(record.nonce);
  nonce[0] ^= 1;
  await assert.rejects(decryptTotpSecret({ ...context, ...record, nonce }), /Authenticator secret unavailable/);
});

test("wrong key is rejected", async () => {
  const { context, record } = await fixture();
  const wrongKey = await importLioraTotpKey(randomBytes(32));
  await assert.rejects(decryptTotpSecret({ ...context, ...record, key: wrongKey }), /Authenticator secret unavailable/);
});

test("changed key identifier is rejected by authenticated context", async () => {
  const { context, record } = await fixture();
  await assert.rejects(decryptTotpSecret({ ...context, ...record, keyId: "liora-test-v2" }), /Authenticator secret unavailable/);
});

test("reject unrelated owner and unsafe key identifiers", async () => {
  const { context, secret, record } = await fixture();
  for (const keyId of ["","a\n","other:owner","a".repeat(65),null]) {
    await assert.rejects(encryptTotpSecret({ ...context, keyId, secret }), /Invalid Liora encryption context/);
  }
  await assert.rejects(encryptTotpSecret({ ...context, ownerId: 2, secret }), /Invalid Liora encryption context/);
  await assert.rejects(decryptTotpSecret({ ...context, ...record, ownerId: 2 }), /Invalid Liora encryption context/);
});

test("reject malformed plaintext and stored records", async () => {
  const { context, record } = await fixture();
  for (const secret of [null, "base32-not-decoded", new Uint8Array(19), new Uint8Array(65)]) {
    await assert.rejects(encryptTotpSecret({ ...context, secret }), /Invalid authenticator secret/);
  }
  await assert.rejects(decryptTotpSecret({ ...context, ...record, nonce: new Uint8Array(11) }), /Authenticator secret unavailable/);
  await assert.rejects(decryptTotpSecret({ ...context, ...record, secretCiphertext: new Uint8Array(35) }), /Authenticator secret unavailable/);
});

test("reject extractable AES keys and incorrect algorithms", async () => {
  const { context, secret } = await fixture();
  const extractable = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const small = await crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, false, ["encrypt", "decrypt"]);
  for (const key of [extractable, small, {}, null]) {
    await assert.rejects(encryptTotpSecret({ ...context, key, secret }), /Invalid Liora encryption key/);
  }
});

test("encryption module does not enable any Worker route", async () => {
  const response = await worker.fetch(new Request("https://liora.invalid/api/auth/totp", { method: "POST" }));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("set-cookie"), null);
});
