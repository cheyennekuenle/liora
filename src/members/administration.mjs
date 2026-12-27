/**
 * The owner's customer list. Opened only by the owner's own passkey and
 * authenticator session, which this module can recognise but not create.
 * Purchases stay with the existing /api/billing/owner routes.
 */
import { readTrustedJson, reply } from "../billing/http.mjs";
import { isOwnerSession } from "../billing/owner-session.mjs";
import { closedResponse } from "../security/closed-response.mjs";
import { unsealText } from "./seal.mjs";
import { createMemberStore } from "./store.mjs";
import { emailContext } from "./worker.mjs";

const BASE = "/api/administration";

const ACTIONS = {
  suspend: (store, id) => store.setStatus(id, "suspended"),
  restore: (store, id) => store.setStatus(id, "active"),
  sign_out: (store, id) => store.signOutEverywhere(id),
  allow_new_keys: (store, id, now) => store.allowNewKeys(id, now)
};

async function list({ config, store, membershipOf, billing, now }) {
  const members = await Promise.all((await store.listMembers()).map(async row => ({
    id: row.account_id,
    email: await unsealText(config.keys.email, emailContext(row.account_id), { nonce: row.email_nonce, ciphertext: row.email_ciphertext }),
    status: row.status, joinedAt: row.created_at, signedInAt: row.signed_in_at, savedAt: row.saved_at,
    newKeysUntil: row.new_keys_until > now ? row.new_keys_until : null,
    membership: await membershipOf(row.account_id, now)
  })));
  return reply(200, { members, connected: { email: config.mail !== null, stripe: billing } });
}

export function createAdministration({ now: clock = Date.now, log = (event, details) => console.error(JSON.stringify({ event, ...details })) } = {}) {
  async function route(request, { config, openDatabase, ownerDatabase, membershipOf, billing }) {
    const key = `${request.method} ${new URL(request.url).pathname}`;
    if (key !== `GET ${BASE}/members` && key !== `POST ${BASE}/decisions`) return null;
    if (!config.live) return reply(503, { error: "elsewhere" });
    const now = clock();
    if (!await isOwnerSession(request, ownerDatabase(), now)) return reply(401, { error: "sign_in_required" });
    if (!config.keys) return reply(503, { error: "closed" });
    const store = createMemberStore(openDatabase());
    if (request.method === "GET") return list({ config, store, membershipOf, billing, now });

    const body = await readTrustedJson(request, config.rp.origin);
    if (!body) return reply(403, { error: "request_rejected" });
    if (!Object.hasOwn(ACTIONS, body.action) || typeof body.id !== "string") return reply(400, { error: "invalid_decision" });
    return await ACTIONS[body.action](store, body.id, now) ? reply(200, { saved: true }) : reply(404, { error: "not_found" });
  }
  return {
    async fetch(request, setup) {
      try {
        return await route(request, setup) ?? closedResponse(request.method);
      } catch (error) {
        log("administration_request_failed", { name: error?.name, code: error?.code });
        return closedResponse(request.method);
      }
    }
  };
}
