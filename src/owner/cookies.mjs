/** Short-lived cookies that tie each sign-in step to one browser. */
import { isSessionToken } from "../security/session-token.mjs";

export const ENROLL_COOKIE = "__Host-liora-enroll";
export const STEP_COOKIE = "__Host-liora-step";

/** Null when the cookie is missing, malformed or sent more than once. */
export function readStepCookie(request, name) {
  const found = (request.headers.get("cookie") ?? "").split(";")
    .map(part => part.trim()).filter(part => part.startsWith(`${name}=`));
  const token = found.length === 1 ? found[0].slice(name.length + 1) : null;
  return isSessionToken(token) ? token : null;
}

export const stepCookie = (name, token, seconds) =>
  `${name}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
export const clearStepCookie = name => stepCookie(name, "", 0);
