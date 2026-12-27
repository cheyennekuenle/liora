/** Passkey and authenticator steps for customers, on Liora's existing primitives. */
import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { encode as encodeQr } from "uqr";
import { encodeTotpSecret } from "../security/totp.mjs";
import { CHALLENGE_LIFETIME_MS, hashChallenge } from "../security/webauthn-challenge.mjs";

const ALGORITHMS = [-7, -257]; // ES256 and RS256
export const base64url = bytes => Buffer.from(bytes).toString("base64url");

/** The library throws on anything malformed or forged. All of it means no. */
async function verified(check) {
  try {
    const result = await check();
    return result.verified ? result : null;
  } catch {
    return null;
  }
}

/** The challenge a passkey signed and its hash, or null if it is unreadable. */
export async function signedChallenge(credential) {
  try {
    const { challenge } = JSON.parse(Buffer.from(credential.response.clientDataJSON, "base64url").toString("utf8"));
    return { challenge, challengeHash: await hashChallenge(challenge) };
  } catch {
    return null;
  }
}

export const creationOptions = ({ rp, challenge, handle, email }) => ({
  challenge,
  rp: { id: rp.rpId, name: "Liora" },
  user: { id: base64url(handle), name: email, displayName: email },
  pubKeyCredParams: ALGORITHMS.map(alg => ({ type: "public-key", alg })),
  timeout: CHALLENGE_LIFETIME_MS,
  attestation: "none",
  authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: rp.userVerification }
});

export const requestOptions = ({ rp, challenge }) => ({
  challenge, rpId: rp.rpId, timeout: CHALLENGE_LIFETIME_MS, userVerification: rp.userVerification
});

export async function verifyCreated({ rp, credential, challenge }) {
  const result = await verified(() => verifyRegistrationResponse({
    response: credential, expectedChallenge: challenge, expectedOrigin: rp.origin, expectedRPID: rp.rpId,
    requireUserVerification: true, supportedAlgorithmIDs: ALGORITHMS
  }));
  return result && result.registrationInfo.credential;
}

/** The new signature count, or null. `passkey` is the stored row. */
export async function verifyUsed({ rp, credential, challenge, passkey }) {
  if (credential.response.userHandle !== base64url(passkey.user_handle)) return null;
  const result = await verified(() => verifyAuthenticationResponse({
    response: credential, expectedChallenge: challenge, expectedOrigin: rp.origin, expectedRPID: rp.rpId,
    requireUserVerification: true,
    credential: { id: passkey.credential_id, publicKey: new Uint8Array(passkey.public_key_cose), counter: passkey.sign_count }
  }));
  return result && result.authenticationInfo.newCounter;
}

/** What an authenticator app needs, shown once. */
export function pairing(secret, email) {
  const text = encodeTotpSecret(secret);
  const uri = `otpauth://totp/Liora:${encodeURIComponent(email)}?secret=${text}&issuer=Liora&algorithm=SHA1&digits=6&period=30`;
  const { data, size } = encodeQr(uri, { ecc: "M", border: 2 });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return { secret: text, uri, qr: { size, path } };
}
