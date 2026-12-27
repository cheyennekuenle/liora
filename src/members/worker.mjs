/**
 * Liora's customer registration and sign-in API.
 *
 * Registration: a paid membership, a code emailed to the address that bought it,
 * then a passkey, then an authenticator code. The purchase is checked on the server
 * and connected to the account in the step that creates it, so neither exists alone.
 * Sign-in: that passkey, then a fresh authenticator code, then a session.
 * Signing in proves who someone is. What they may open depends on their
 * membership, which is decided by src/billing/membership.mjs and nothing else.
 */
import { randomInt, randomUUID } from "node:crypto";
import { readTrustedJson, reply } from "../billing/http.mjs";
import { normalizeEmail } from "../billing/reconcile.mjs";
import { clearStepCookie, readStepCookie, stepCookie } from "../owner/cookies.mjs";
import { closedResponse } from "../security/closed-response.mjs";
import { createSessionToken, hashSessionToken } from "../security/session-token.mjs";
import { generateTotpSecret, verifyTotpCode } from "../security/totp.mjs";
import { CHALLENGE_LIFETIME_MS, createWebAuthnChallenge } from "../security/webauthn-challenge.mjs";
import { keyedDigest, seal, sealText, unseal, unsealText } from "./seal.mjs";
import { clearMemberCookie, memberCookie, readMemberSession } from "./session.mjs";
import { createMemberStore, SIGNUP_LIFETIME_MS } from "./store.mjs";
import { creationOptions, pairing, requestOptions, signedChallenge, verifyCreated, verifyUsed } from "./webauthn.mjs";

const BASE = "/api/members";
const JOIN_COOKIE = "__Host-liora-join";
const STEP_COOKIE = "__Host-liora-member-step";

export const emailContext = accountId => `liora:member:v1:${accountId}:email`;
const totpContext = accountId => `liora:member:v1:${accountId}:totp`;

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
const digits = value => (typeof value === "string" ? value.replace(/\s/gu, "") : "");
const codeDigest = (keys, tokenHash, code) => keyedDigest(keys.lookup, `email-code:${tokenHash}:${code}`);

/** True for an account the owner has opened for replacement keys. It has already paid its way in. */
const renewing = (existing, now) => existing?.status === "active" && existing.new_keys_until > now;

/** Brings what is known about this buyer up to date with Stripe. False when Stripe cannot say. */
async function askStripe(email, { registration, now, log }) {
  try {
    await registration.refresh(email, now);
    return true;
  } catch (error) {
    log("member_purchase_check_failed", { stripeStatus: error?.status ?? null });
    return false;
  }
}
/** True when this address has bought a membership that no account has yet. Unknown counts as no. */
const hasPaid = async (email, context) =>
  await askStripe(email, context) && (await context.registration.eligible(email, context.now)).length > 0;

/** The answer is the same whether or not the address has paid, or already has an account. */
async function begin(request, body, context) {
  const { config: { keys, mail }, mailer, registration, store, now, log, waitUntil } = context;
  if (!mail) return refuse(503, "email_unavailable");
  const email = normalizeEmail(body.email);
  if (!email) return refuse(400, "invalid_email");

  const emailLookup = await keyedDigest(keys.lookup, `email:${email}`);
  const existing = await store.memberByEmail(emailLookup);
  const mayRenew = renewing(existing, now);
  if (!registration && !mayRenew) return refuse(503, "memberships_unavailable");
  const accountId = existing?.account_id ?? randomUUID();
  const token = createSessionToken(), tokenHash = await hashSessionToken(token);
  const code = String(randomInt(100000000)).padStart(8, "0");
  const reserved = await store.reserveSignup({
    tokenHash, accountId, emailLookup, now,
    userHandle: existing?.user_handle ?? crypto.getRandomValues(new Uint8Array(32)),
    email: await sealText(keys.email, emailContext(accountId), email),
    codeHash: !existing || mayRenew ? await codeDigest(keys, tokenHash, code) : ""
  });
  if (!reserved) return refuse(429, "too_many_codes");

  // Decided after the answer, so its timing says nothing about the address either.
  // Without a paid purchase nothing is sent, and the steps below refuse as well.
  waitUntil((async () => {
    if (existing && !mayRenew) return mailer("known", { to: email });
    if (mayRenew || await hasPaid(email, context)) return mailer("verify", { to: email, code });
  })().catch(error => log("member_email_failed", { reason: error?.message })));
  return answer(202, { sent: true }, stepCookie(JOIN_COOKIE, token, SIGNUP_LIFETIME_MS / 1000));
}

/** The unfinished registration belonging to this browser, or null. */
async function currentSignup(request, { store, now }) {
  const token = readStepCookie(request, JOIN_COOKIE);
  return token && store.findSignup(await hashSessionToken(token), now);
}
const signupEmail = (signup, { config }) =>
  unsealText(config.keys.email, emailContext(signup.account_id), { nonce: signup.email_nonce, ciphertext: signup.email_ciphertext });

/**
 * The purchases that let this registration go on, or null when there is none.
 * An existing account needs none here: completeSignup decides whether it may renew.
 */
async function purchasesFor(signup, context) {
  const { registration, store, now } = context;
  const found = registration ? await registration.eligible(await signupEmail(signup, context), now) : [];
  return found.length > 0 || await store.memberByEmail(signup.email_lookup) ? found : null;
}

async function offerPasskey(signup, context) {
  const { config, store, now } = context;
  const { challenge, challengeHash } = await createWebAuthnChallenge({ purpose: "passkey_registration", nowMs: now });
  return await store.offerPasskey(signup.token_hash, challengeHash, now)
    ? answer(200, { options: creationOptions({ rp: config.rp, challenge, handle: signup.user_handle, email: await signupEmail(signup, context) }) })
    : refuse(410, "start_again");
}

async function verifyEmail(request, body, context) {
  const { config, store, now } = context;
  const signup = await currentSignup(request, context);
  if (!signup) return refuse(410, "start_again");
  const attempt = await store.reserveCodeAttempt(signup.token_hash, now);
  if (!attempt) return refuse(410, "start_again");
  const given = await codeDigest(config.keys, signup.token_hash, digits(body.code));
  if (!sameText(given, attempt.code_hash ?? "")) return refuse(400, "code_refused");
  if (!await purchasesFor(signup, context)) return refuse(403, "payment_required");
  if (!await store.emailVerified(signup.token_hash, now)) return refuse(400, "code_refused");
  return offerPasskey(signup, context);
}

/** Another try for someone whose browser closed the passkey prompt. */
async function passkeyAgain(request, body, context) {
  const signup = await currentSignup(request, context);
  return signup ? offerPasskey(signup, context) : refuse(410, "start_again");
}

async function enrollPasskey(request, body, context) {
  const { config, store, now } = context;
  const signup = await currentSignup(request, context);
  const signed = signup && await signedChallenge(body.credential);
  if (!signed || !await store.takePasskeyOffer(signup.token_hash, signed.challengeHash, now)) return refuse(410, "start_again");
  const created = await verifyCreated({ rp: config.rp, credential: body.credential, challenge: signed.challenge });
  if (!created) return refuse(400, "passkey_refused");

  const secret = generateTotpSecret();
  const held = await store.holdFactors(signup.token_hash, {
    credentialId: created.id, publicKey: created.publicKey, signCount: created.counter,
    totp: await seal(config.keys.totp, totpContext(signup.account_id), secret)
  });
  return held ? answer(200, pairing(secret, await signupEmail(signup, context))) : refuse(410, "start_again");
}

async function enrollAuthenticator(request, body, context) {
  const { config, store, now } = context;
  const signup = await currentSignup(request, context);
  if (!signup || signup.credential_id === null) return refuse(410, "start_again");
  const secret = await unseal(config.keys.totp, totpContext(signup.account_id), { nonce: signup.totp_nonce, ciphertext: signup.totp_ciphertext });
  const step = await verifyTotpCode({ secret, code: digits(body.code), nowMs: now });
  if (step === null) return refuse(400, "code_refused");
  // Asked again: money can be returned, or the purchase connected, since the first step.
  if (!await store.memberByEmail(signup.email_lookup) &&
      !(context.registration && await askStripe(await signupEmail(signup, context), context))) return refuse(503, "memberships_unavailable");
  const purchases = await purchasesFor(signup, context);
  if (!purchases) return refuse(403, "payment_required", clearStepCookie(JOIN_COOKIE));
  const token = createSessionToken();
  return await store.completeSignup({ signup, purchases, step, sessionHash: await hashSessionToken(token), now })
    ? answer(200, { open: true }, memberCookie(token), clearStepCookie(JOIN_COOKIE))
    : refuse(409, "start_again", clearStepCookie(JOIN_COOKIE));
}

async function signInOptions(request, body, { config, store, now }) {
  const { challenge, challengeHash } = await createWebAuthnChallenge({ purpose: "passkey_assertion", nowMs: now });
  await store.addChallenge(challengeHash, now);
  return answer(200, { options: requestOptions({ rp: config.rp, challenge }) });
}

async function signInPasskey(request, body, { config, store, now }) {
  const id = body.credential?.id;
  const passkey = typeof id === "string" && /^[A-Za-z0-9_-]{1,2048}$/u.test(id) ? await store.findPasskey(id) : null;
  if (!passkey) return refuse(403, "passkey_refused");
  if (!await store.reserveAttempt(passkey.account_id, "passkey_assertion", now)) return refuse(429, "too_many_tries");
  const signed = await signedChallenge(body.credential);
  if (!signed || !await store.takeChallenge(signed.challengeHash, now)) return refuse(410, "start_again");
  const newCount = await verifyUsed({ rp: config.rp, credential: body.credential, challenge: signed.challenge, passkey });
  if (newCount === null) return refuse(403, "passkey_refused");

  const token = createSessionToken();
  return await store.passkeyVerified({ passkey, newCount, stepHash: await hashSessionToken(token), now })
    ? answer(200, { next: "code" }, stepCookie(STEP_COOKIE, token, CHALLENGE_LIFETIME_MS / 1000))
    : refuse(410, "start_again");
}

async function signInCode(request, body, { config, store, now }) {
  const cookie = readStepCookie(request, STEP_COOKIE);
  const stepHash = cookie && await hashSessionToken(cookie);
  const found = stepHash && await store.findStep(stepHash, now);
  if (!found) return refuse(410, "start_again");
  if (!await store.reserveAttempt(found.account_id, "totp_verification", now)) return refuse(429, "too_many_tries");
  const secret = await unseal(config.keys.totp, totpContext(found.account_id), { nonce: found.nonce, ciphertext: found.secret_ciphertext });
  const step = await verifyTotpCode({ secret, code: digits(body.code), nowMs: now, lastAcceptedCounter: found.last_accepted_step });
  if (step === null) return refuse(400, "code_refused");
  const token = createSessionToken();
  return await store.openSession({ found, step, stepHash, sessionHash: await hashSessionToken(token), now })
    ? answer(200, { open: true }, memberCookie(token), clearStepCookie(STEP_COOKIE))
    : refuse(400, "code_refused");
}

async function signOut(request, body, { store, now }) {
  const session = await readMemberSession(request, store, now);
  if (session) await store.endSession(session.sessionHash);
  return answer(200, { signedOut: true }, clearMemberCookie(), clearStepCookie(STEP_COOKIE));
}

async function status(request, { config, store, membershipOf, now }) {
  if (!config.live) return { state: "elsewhere" };
  if (!config.keys) return { state: "closed" };
  const session = await readMemberSession(request, store, now);
  if (!session) return { state: "sign_in", joining: config.mail !== null };
  return {
    state: "open", expiresAt: session.expiresAt,
    email: await unsealText(config.keys.email, emailContext(session.accountId), session.email),
    membership: await membershipOf(session.accountId, now)
  };
}

const ROUTES = {
  [`POST ${BASE}/join/begin`]: begin,
  [`POST ${BASE}/join/email`]: verifyEmail,
  [`POST ${BASE}/join/passkey/options`]: passkeyAgain,
  [`POST ${BASE}/join/passkey`]: enrollPasskey,
  [`POST ${BASE}/join/authenticator`]: enrollAuthenticator,
  [`POST ${BASE}/sign-in/options`]: signInOptions,
  [`POST ${BASE}/sign-in/passkey`]: signInPasskey,
  [`POST ${BASE}/sign-in/code`]: signInCode,
  [`POST ${BASE}/sign-out`]: signOut
};

export function createMemberWorker({
  now: clock = Date.now,
  log = (event, details) => console.error(JSON.stringify({ event, ...details }))
} = {}) {
  /** `openDatabase` is called only when a request genuinely needs the store. */
  async function route(request, { config, openDatabase, mailer, membershipOf, registration, waitUntil }) {
    const key = `${request.method} ${new URL(request.url).pathname}`, action = ROUTES[key];
    if (!action && key !== `GET ${BASE}/status`) return null;
    const context = { config, mailer, membershipOf, registration, waitUntil, log, now: clock() };
    if (config.live && config.keys) context.store = createMemberStore(openDatabase());
    if (!action) return answer(200, await status(request, context));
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
        log("member_request_failed", { name: error?.name, code: error?.code });
        return closedResponse(request.method);
      }
    }
  };
}
