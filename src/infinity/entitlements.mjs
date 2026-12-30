import { reply } from "../billing/http.mjs";
import { readMemberSession } from "../members/session.mjs";
import { keyedDigest } from "../members/seal.mjs";
import { closedResponse } from "../security/closed-response.mjs";
import { layoutPresets } from "./layouts.mjs";

const ROUTE = /^\/infinity\/(owner|member)\/(access|layouts|workspace\.js|insights\.js|layouts\.js)$/u;

// Feature access is separate from the existing workspace and vault permissions.
// Only the existing owner check or an open, verified Infinity membership grants it.
async function authorize(scope, request, { config, isOwner, sessions, membershipOf }, now) {
  if (!config.live) return { status: 503, error: "closed" };
  if (scope === "owner") {
    return await isOwner(request, now) ? { vaultId: "owner" } : { status: 401, error: "sign_in_required" };
  }
  const store = sessions();
  const session = store && await readMemberSession(request, store, now);
  if (!session) return { status: 401, error: "sign_in_required" };
  const membership = await membershipOf(session.accountId, now);
  if (membership?.hasAccess !== true || membership.tier !== "infinity") {
    return { status: 403, error: "infinity_required" };
  }
  return { vaultId: `member:${session.accountId}` };
}

export function createInfinity({ services, read, now = Date.now }) {
  return async (request, context) => {
    const match = ROUTE.exec(new URL(request.url).pathname);
    if (!match) return closedResponse(request.method);
    const [, scope, resource] = match;
    if (request.method !== "GET" && !(resource === "layouts" && request.method === "POST")) return closedResponse(request.method);
    try {
      const parts = await services(context);
      const at = now();
      const access = await authorize(scope, request, parts, at);
      if (!access.vaultId) return reply(access.status, { error: access.error });
      if (resource === "access" || resource === "layouts") {
        // This value binds the open tab to its workspace. Authorization and
        // vault selection have already come from the authenticated session.
        const keys = parts.config.keys;
        const workspace = keys ? (await keyedDigest(keys.lookup, `vault-name:${access.vaultId}`)).slice(0, 24) : null;
        if (resource === "access") return reply(200, { workspace });
        if (!keys) return reply(503, { error: "closed" });
        if (request.headers.get("X-Liora-Workspace") !== workspace) return reply(403, { error: "workspace_changed" });
        return await layoutPresets(request, parts, access.vaultId, at);
      }
      const headers = new Headers(closedResponse("GET").headers);
      headers.set("Content-Type", "text/javascript; charset=utf-8");
      headers.set("Cache-Control", "private, no-store");
      return new Response(await read(resource), { headers });
    } catch {
      return closedResponse(request.method);
    }
  };
}
