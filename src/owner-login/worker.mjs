/**
 * The owner's separate login: email address, password and a code from the
 * authenticator already enrolled at /owner/. Live address only, like the rest of
 * the owner's sign-in. Nothing here can enroll anyone or change a credential.
 */
import { verify } from "otplib";
import { readTrustedJson, reply } from "../billing/http.mjs";
import { createOwnerStore } from "../owner/store.mjs";
import { CONSUME_TOTP_SQL } from "../security/auth-protection.mjs";
import { closedResponse } from "../security/closed-response.mjs";
import { decryptTotpSecret } from "../security/totp-secret-crypto.mjs";
import { createLoginCookie, loadLogin } from "./session.mjs";

const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; " +
  "img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const FILES = {
  "/owner-login": ["index.html", "text/html; charset=utf-8"],
  "/owner-login/": ["index.html", "text/html; charset=utf-8"],
  "/owner-login/login.js": ["login.js", "text/javascript; charset=utf-8"]
};
/** One answer for every wrong detail, so it never says which one was right. */
const refused = () => reply(403, { error: "refused" });

/** The time step a correct code belongs to, or null. */
async function verifiedStep(secret, code, now) {
  if (typeof code !== "string" || !/^[0-9]{6}$/u.test(code)) return null;
  const result = await verify({ secret, token: code, epoch: Math.floor(now / 1000), epochTolerance: 30 });
  return result.valid ? result.timeStep : null;
}

async function signIn(request, { config, env, openDatabase, now }) {
  if (!config.live) return reply(503, { error: "elsewhere" });
  const login = loadLogin(env);
  if (!login || !config.totp) return reply(503, { error: "closed" });
  const body = await readTrustedJson(request, config.rp.origin);
  if (!body) return reply(403, { error: "request_rejected" });
  // Checked first, so a stranger cannot use up the owner's authenticator attempts.
  if (!login.matches(body.email, body.password)) return refused();

  const db = openDatabase();
  if (!await createOwnerStore(db).reserveAttempt("totp_verification", now)) return refused();
  const found = await db.prepare(`
    SELECT t.key_id, t.nonce, t.secret_ciphertext, t.enrolled_at
    FROM liora_owner o JOIN liora_totp t ON t.owner_id = o.id
    WHERE o.id = ?1 AND o.status = 'active' AND t.revoked_at IS NULL
  `).bind(1).first();
  if (!found) return refused();
  if (found.key_id !== config.totp.keyId) throw new Error("Authenticator key unavailable");
  const secret = await decryptTotpSecret({
    ...config.totp, ownerId: 1, nonce: found.nonce, secretCiphertext: found.secret_ciphertext
  });
  const step = await verifiedStep(secret, body.code, now), enrolledAt = Number(found.enrolled_at);
  // Each code works once, here and at /owner/ together.
  if (step === null || !await db.prepare(CONSUME_TOTP_SQL)
    .bind(step, found.key_id, found.nonce, found.secret_ciphertext, enrolledAt, now).first()) return refused();

  const response = reply(200, { open: true });
  response.headers.append("Set-Cookie", createLoginCookie(login, { now, enrolledAt }));
  return response;
}

export function createOwnerLogin({ read, now: clock = Date.now, log = (event, details) => console.error(JSON.stringify({ event, ...details })) }) {
  async function route(request, setup) {
    const { pathname } = new URL(request.url), { method } = request;
    if (method === "POST" && pathname === "/owner-login") return signIn(request, { ...setup, now: clock() });
    if ((method !== "GET" && method !== "HEAD") || !Object.hasOwn(FILES, pathname)) return null;
    const [name, type] = FILES[pathname], headers = new Headers(closedResponse("GET").headers);
    headers.set("Content-Type", type);
    headers.set("Content-Security-Policy", POLICY);
    return new Response(method === "HEAD" ? null : await read(name), { headers });
  }
  return {
    async fetch(request, setup) {
      try {
        return await route(request, setup) ?? closedResponse(request.method);
      } catch (error) {
        // The kind of failure only: a full message could describe credentials.
        log("owner_login_failed", { name: error?.name, code: error?.code });
        return closedResponse(request.method);
      }
    }
  };
}
