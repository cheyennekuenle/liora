// Same-origin calls for customer accounts, and the browser's passkey prompts.
export async function api(path, body, base = "/api/members/") {
  try {
    const response = await fetch(base + path, { method: body ? "POST" : "GET", cache: "no-store", headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body) });
    const json = response.headers.get("content-type")?.startsWith("application/json");
    return { ...(json ? await response.json() : {}), ok: response.ok && !!json, status: response.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

/* Browsers exchange passkey data as bytes; the API uses base64url text. */
const toBytes = (text) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const toText = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
function describe(credential, names) {
  const response = Object.fromEntries(names.map((name) => [name, credential.response[name] && toText(credential.response[name])]));
  return { id: credential.id, rawId: toText(credential.rawId), type: credential.type, clientExtensionResults: {}, response };
}
export const createPasskey = async (options) => describe(await navigator.credentials.create({ publicKey: { ...options, challenge: toBytes(options.challenge), user: { ...options.user, id: toBytes(options.user.id) } } }), ["clientDataJSON", "attestationObject"]);
export const usePasskey = async (options) => describe(await navigator.credentials.get({ publicKey: { ...options, challenge: toBytes(options.challenge) } }), ["clientDataJSON", "authenticatorData", "signature", "userHandle"]);
export const canUsePasskeys = () => typeof PublicKeyCredential === "function";
