/**
 * Liora's owner enrollment and sign-in API.
 *
 * Enrollment: private invitation, then a passkey, then an authenticator code.
 * Sign-in: that passkey, then a fresh authenticator code, then a session.
 * No name, email address or membership is asked for, stored or returned.
 */
import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { encode as encodeQr } from "uqr";
import { readTrustedJson, reply } from "../billing/http.mjs";
import { isOwnerSession } from "../billing/owner-session.mjs";
import { clearLoginCookie, LOGIN_COOKIE, readLoginSession } from "../owner-login/session.mjs";
import { closedResponse } from "../security/closed-response.mjs";
import {
  clearSessionCookie, createSessionCookie, createSessionToken, hashSessionToken, readSessionCookie
} from "../security/session-token.mjs";
import { decryptTotpSecret, encryptTotpSecret } from "../security/totp-secret-crypto.mjs";
import { encodeTotpSecret, generateTotpSecret, verifyTotpCode } from "../security/totp.mjs";
import { CHALLENGE_LIFETIME_MS, createWebAuthnChallenge, hashChallenge } from "../security/webauthn-challenge.mjs";
import { hashInvitation } from "./config.mjs";
import { clearStepCookie, ENROLL_COOKIE, readStepCookie, STEP_COOKIE, stepCookie } from "./cookies.mjs";
import { createOwnerStore, ENROLLMENT_LIFETIME_MS } from "./store.mjs";

const BASE = "/api/owner";
const ALGORITHMS = [-7, -257]; // ES256 and RS256
const base64url = bytes => Buffer.from(bytes).toString("base64url");

function answer(status, body, ...cookies) {
  const response = reply(status, body);
  for (const cookie of cookies) response.headers.append("Set-Cookie", cookie);
  return response;
}
const refuse = (status, error, ...cookies) => answer(status, { error }, ...cookies);

function sameText(a, b) {
  let difference = a.length ^ b.length;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

/** The hash of the challenge a passkey signed, or null if it is unreadable. */
async function signedChallenge(credential) {
  try {
    const client = JSON.parse(Buffer.from(credential.response.clientDataJSON, "base64url").toString("utf8"));
    return { challenge: client.challenge, challengeHash: await hashChallenge(client.challenge) };
  } catch {
    return null;
  }
}

/** The library throws on anything malformed or forged. All of it means no. */
async function verified(check) {
  try {
    const result = await check();
    return result.verified ? result : null;
  } catch {
    return null;
  }
}

function qrFor(text) {
  const { data, size } = encodeQr(text, { ecc: "M", border: 2 });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return { size, path };
}

async function describeState(request, { config, db, store, now }) {
  if (!config.live) return { state: "elsewhere" };
  if (!config.totp) return { state: "closed" };
  const login = await readLoginSession(request, db, now);
  if (login) return { state: "open", expiresAt: login.expiresAt };
  if (await isOwnerSession(request, db, now)) {
    const token = readSessionCookie(request.headers.get("cookie"));
    return { state: "open", expiresAt: await store.sessionExpiry(await hashSessionToken(token)) };
  }
  const invited = config.invitationHash !== null && !await store.invitationSpent(config.invitationHash);
  if (await store.ownerStatus() === "active") return { state: "sign_in", invited };
  return { state: invited ? "invitation" : "closed" };
}

async function beginEnrollment(request, body, { config, store, now }) {
  const code = typeof body.invitation === "string" ? body.invitation.trim() : "";
  if (!await store.reserveInvitationAttempt(now)) return refuse(429, "too_many_tries");
  const genuine = sameText(await hashInvitation(code), config.invitationHash ?? "") &&
    !await store.invitationSpent(config.invitationHash);
  if (!genuine) return refuse(403, "invitation_refused");

  const token = createSessionToken();
  const challenge = await createWebAuthnChallenge({ purpose: "passkey_registration", nowMs: now });
  const handle = await store.beginEnrollment({
    tokenHash: await hashSessionToken(token), invitationHash: config.invitationHash, challenge,
    newHandle: crypto.getRandomValues(new Uint8Array(32)), now
  });
  return answer(200, {
    options: {
      challenge: challenge.challenge,
      rp: { id: config.rp.rpId, name: "Liora" },
      user: { id: base64url(handle), name: "Liora owner", displayName: "Liora owner" },
      pubKeyCredParams: ALGORITHMS.map(alg => ({ type: "public-key", alg })),
      timeout: CHALLENGE_LIFETIME_MS,
      attestation: "none",
      authenticatorSelection: {
        residentKey: "required", requireResidentKey: true, userVerification: config.rp.userVerification
      }
    }
  }, stepCookie(ENROLL_COOKIE, token, ENROLLMENT_LIFETIME_MS / 1000));
}

/** The unfinished enrollment belonging to this browser, or null. */
async function currentEnrollment(request, { config, store, now }) {
  const token = readStepCookie(request, ENROLL_COOKIE);
  if (!token || !config.invitationHash) return null;
  const tokenHash = await hashSessionToken(token);
  const row = await store.findEnrollment(tokenHash, config.invitationHash, now);
  return row && { ...row, tokenHash };
}

async function enrollPasskey(request, body, context) {
  const { config, store, now } = context;
  const enrollment = await currentEnrollment(request, context);
  if (!enrollment || enrollment.credential_id !== null) return refuse(410, "start_again");

  const signed = await signedChallenge(body.credential);
  if (signed?.challengeHash !== enrollment.challenge_hash ||
      !await store.consumeChallenge(signed.challengeHash, "passkey_registration", now)) {
    return refuse(410, "start_again");
  }
  const result = await verified(() => verifyRegistrationResponse({
    response: body.credential, expectedChallenge: signed.challenge,
    expectedOrigin: config.rp.origin, expectedRPID: config.rp.rpId,
    requireUserVerification: true, supportedAlgorithmIDs: ALGORITHMS
  }));
  if (!result) return refuse(400, "passkey_refused");

  const secret = generateTotpSecret();
  const encrypted = await encryptTotpSecret({ ...config.totp, ownerId: 1, secret });
  const { id, publicKey, counter } = result.registrationInfo.credential;
  if (!await store.holdFactors(enrollment.tokenHash, {
    credentialId: id, publicKey, signCount: counter, ...encrypted
  })) return refuse(410, "start_again");

  // Shown once, over HTTPS, to the browser that proved the invitation and passkey.
  const text = encodeTotpSecret(secret);
  const uri = `otpauth://totp/Liora:Owner?secret=${text}&issuer=Liora&algorithm=SHA1&digits=6&period=30`;
  return answer(200, { secret: text, uri, qr: qrFor(uri) });
}

async function openSecret(row, { config }) {
  if (row.key_id !== config.totp.keyId) throw new Error("Authenticator key unavailable");
  return decryptTotpSecret({
    ...config.totp, ownerId: 1, nonce: row.nonce, secretCiphertext: row.secret_ciphertext
  });
}

async function enrollAuthenticator(request, body, context) {
  const { store, now } = context;
  const enrollment = await currentEnrollment(request, context);
  if (!enrollment || enrollment.credential_id === null) return refuse(410, "start_again");

  const step = await verifyTotpCode({ secret: await openSecret(enrollment, context), code: body.code, nowMs: now });
  if (step === null) return refuse(400, "code_refused");
  const complete = await store.completeEnrollment({
    tokenHash: enrollment.tokenHash, invitationHash: context.config.invitationHash, step, now
  });
  return complete
    ? answer(200, { enrolled: true }, clearStepCookie(ENROLL_COOKIE), clearSessionCookie())
    : refuse(409, "start_again", clearStepCookie(ENROLL_COOKIE));
}

async function signInOptions(request, body, { config, store, now }) {
  if (await store.ownerStatus() !== "active") return refuse(409, "not_enrolled");
  const challenge = await createWebAuthnChallenge({ purpose: "passkey_assertion", nowMs: now });
  await store.addChallenge(challenge);
  return answer(200, {
    options: {
      challenge: challenge.challenge, rpId: config.rp.rpId,
      timeout: CHALLENGE_LIFETIME_MS, userVerification: config.rp.userVerification
    }
  });
}

async function signInPasskey(request, body, { config, store, now }) {
  const id = body.credential?.id;
  const passkey = typeof id === "string" && /^[A-Za-z0-9_-]{1,2048}$/u.test(id) ? await store.findPasskey(id) : null;
  // An unknown passkey cannot succeed, so it does not use up the owner's attempts.
  if (!passkey) return refuse(403, "passkey_refused");
  if (!await store.reserveAttempt("passkey_assertion", now)) return refuse(429, "too_many_tries");

  const signed = await signedChallenge(body.credential);
  if (!signed || !await store.consumeChallenge(signed.challengeHash, "passkey_assertion", now)) {
    return refuse(410, "start_again");
  }
  const oldCount = Number(passkey.sign_count);
  const result = body.credential.response.userHandle === base64url(passkey.user_handle) &&
    await verified(() => verifyAuthenticationResponse({
      response: body.credential, expectedChallenge: signed.challenge,
      expectedOrigin: config.rp.origin, expectedRPID: config.rp.rpId, requireUserVerification: true,
      credential: { id: passkey.credential_id, publicKey: new Uint8Array(passkey.public_key_cose), counter: oldCount }
    }));
  if (!result) return refuse(403, "passkey_refused");

  const token = createSessionToken();
  const saved = await store.passkeyVerified({
    credentialId: passkey.credential_id, oldCount, newCount: result.authenticationInfo.newCounter,
    continuation: {
      challengeHash: await hashSessionToken(token), purpose: "totp_continuation",
      createdAt: now, expiresAt: now + CHALLENGE_LIFETIME_MS
    }
  });
  return saved
    ? answer(200, { next: "code" }, stepCookie(STEP_COOKIE, token, CHALLENGE_LIFETIME_MS / 1000))
    : refuse(410, "start_again");
}

async function signInCode(request, body, context) {
  const { store, now } = context;
  const step = readStepCookie(request, STEP_COOKIE);
  const challengeHash = step && await hashSessionToken(step);
  const found = challengeHash && await store.findContinuation(challengeHash, now);
  if (!found) return refuse(410, "start_again");
  if (!await store.reserveAttempt("totp_verification", now)) return refuse(429, "too_many_tries");

  const counter = await verifyTotpCode({
    secret: await openSecret(found, context), code: body.code, nowMs: now,
    lastAcceptedCounter: found.last_accepted_step === null ? -1 : Number(found.last_accepted_step)
  });
  if (counter === null) return refuse(400, "code_refused");

  const token = createSessionToken();
  return await store.openSession({ tokenHash: await hashSessionToken(token), challengeHash, found, step: counter, now })
    ? answer(200, { open: true }, createSessionCookie(token), clearStepCookie(STEP_COOKIE))
    : refuse(400, "code_refused");
}

async function signOut(request, body, { store, now }) {
  const token = readSessionCookie(request.headers.get("cookie"));
  if (token) await store.revokeSession(await hashSessionToken(token), now);
  const login = request.headers.get("cookie")?.includes(`${LOGIN_COOKIE}=`) ? [clearLoginCookie()] : [];
  return answer(200, { signedOut: true }, clearSessionCookie(), clearStepCookie(STEP_COOKIE), ...login);
}

const ROUTES = {
  [`POST ${BASE}/enroll/begin`]: beginEnrollment,
  [`POST ${BASE}/enroll/passkey`]: enrollPasskey,
  [`POST ${BASE}/enroll/authenticator`]: enrollAuthenticator,
  [`POST ${BASE}/sign-in/options`]: signInOptions,
  [`POST ${BASE}/sign-in/passkey`]: signInPasskey,
  [`POST ${BASE}/sign-in/code`]: signInCode,
  [`POST ${BASE}/sign-out`]: signOut
};

export function createOwnerWorker({
  now: clock = Date.now,
  log = (event, details) => console.error(JSON.stringify({ event, ...details }))
} = {}) {
  /** `openDatabase` is called only when a request genuinely needs the store. */
  async function route(request, { config, openDatabase }) {
    const key = `${request.method} ${new URL(request.url).pathname}`;
    const action = ROUTES[key];
    if (!action && key !== `GET ${BASE}/status`) return null;

    const context = { config, now: clock() };
    if (config.live && config.totp) {
      context.db = openDatabase();
      context.store = createOwnerStore(context.db);
    }
    if (!action) return answer(200, await describeState(request, context));
    if (!context.store) return null;
    const body = await readTrustedJson(request, config.rp.origin);
    return body ? action(request, body, context) : refuse(403, "request_rejected");
  }

  return {
    async fetch(request, setup) {
      try {
        return await route(request, setup) ?? closedResponse(request.method);
      } catch (error) {
        // The kind of failure only: a full message could describe credentials.
        log("owner_request_failed", { name: error?.name, code: error?.code });
        return closedResponse(request.method);
      }
    }
  };
}
