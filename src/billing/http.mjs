import { closedResponse } from "../security/closed-response.mjs";

/** JSON answers carry the same protective headers as every closed response. */
export function reply(status, body) {
  const headers = new Headers(closedResponse("GET").headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers });
}

/** The exact request bytes, or null when over the limit. */
export async function readBody(request, limit) {
  if (Number(request.headers.get("content-length") ?? 0) > limit) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** Cross-site pages cannot send this origin, so they cannot act for a member. */
export async function readTrustedJson(request, origin) {
  if (request.headers.get("origin") !== origin) return null;
  if (!/^application\/json(?:;|$)/iu.test(request.headers.get("content-type") ?? "")) return null;
  const body = await readBody(request, 4096);
  if (body === null) return null;
  try {
    const value = JSON.parse(new TextDecoder().decode(body));
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
