/** Local stand-ins for the owner's sign-in: Postgres in memory, and a passkey device. */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { loadOwnerConfig } from "../src/owner/config.mjs";
import { createOwnerDatabase } from "../src/owner/database.mjs";
import { createOwnerWorker } from "../src/owner/worker.mjs";

export const ORIGIN = "https://liora.example";
export const INVITATION = "a-private-invitation-0123456789";
export const NOW = Date.UTC(2027, 0, 15, 12);
const MIGRATIONS = new URL("../netlify/database/migrations/", import.meta.url);

let shared = null;
after(() => shared?.close());

/** Starting Postgres is slow, so each test file starts one and rebuilds it empty per test. */
export async function createPostgres() {
  const pg = (shared ??= new PGlite());
  await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  for (const name of readdirSync(MIGRATIONS).sort()) await pg.exec(readFileSync(new URL(name, MIGRATIONS), "utf8"));
  // PGlite has one connection, so transactions wait for each other here.
  let free = Promise.resolve();
  const query = (sql, params) => pg.query(sql, params);
  return {
    pg,
    async query(sql, params) { await free; return query(sql, params); },
    async connect() {
      const before = free;
      let release;
      free = new Promise(resolve => { release = resolve; });
      await before;
      return { query, release };
    }
  };
}

const sha256 = data => createHash("sha256").update(data).digest();
const b64 = data => Buffer.from(data).toString("base64url");
const bytes = (major, data) => Buffer.concat([
  data.length < 24 ? Buffer.from([major | data.length]) : data.length < 256
    ? Buffer.from([major | 24, data.length]) : Buffer.from([major | 25, data.length >> 8, data.length & 255]), data
]);

/** Signs like a real authenticator. Options let tests forge one detail at a time. */
export function createPasskeyDevice() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = randomBytes(32);
  let counter = 0, handle = null;
  const authData = ({ rpId = "liora.example", flags, count }, extra = Buffer.alloc(0)) => {
    const tail = Buffer.alloc(5);
    tail[0] = flags;
    tail.writeUInt32BE(count, 1);
    return Buffer.concat([sha256(rpId), tail, extra]);
  };
  const client = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const envelope = response => ({ id: b64(id), rawId: b64(id), type: "public-key", clientExtensionResults: {}, response });
  return {
    id: b64(id),
    create(options, { origin = ORIGIN, rpId, verified = true } = {}) {
      handle = options.user.id;
      const { x, y } = publicKey.export({ format: "jwk" });
      const cose = Buffer.concat([Buffer.from("a5010203262001", "hex"),
        Buffer.from([0x21]), bytes(0x40, Buffer.from(x, "base64url")), Buffer.from([0x22]), bytes(0x40, Buffer.from(y, "base64url"))]);
      const data = authData({ rpId, flags: verified ? 0x45 : 0x41, count: counter },
        Buffer.concat([Buffer.alloc(16), Buffer.from([0, id.length]), id, cose]));
      const attestation = Buffer.concat([Buffer.from([0xa3]), bytes(0x60, Buffer.from("fmt")), bytes(0x60, Buffer.from("none")),
        bytes(0x60, Buffer.from("attStmt")), Buffer.from([0xa0]), bytes(0x60, Buffer.from("authData")), bytes(0x40, data)]);
      return envelope({ clientDataJSON: b64(client("webauthn.create", options.challenge, origin)), attestationObject: b64(attestation) });
    },
    get(options, { origin = ORIGIN, rpId, verified = true, count = counter += 1, tamper = false, userHandle = handle } = {}) {
      const clientData = client("webauthn.get", options.challenge, origin);
      const data = authData({ rpId, flags: verified ? 0x05 : 0x01, count });
      const signature = sign("sha256", Buffer.concat([data, sha256(clientData)]), privateKey);
      if (tamper) signature[signature.length - 1] ^= 1;
      return envelope({ clientDataJSON: b64(clientData), authenticatorData: b64(data), signature: b64(signature), userHandle });
    }
  };
}

/** One browser: keeps cookies the way a real one would, and talks to the API. */
export async function createHarness({ pool = null, invitation = INVITATION, key = randomBytes(32).toString("base64"), deployContext = "production" } = {}) {
  pool ??= await createPostgres();
  const settings = { LIORA_OWNER_INVITATION: invitation, LIORA_TOTP_KEY: key };
  const clock = { now: NOW };
  const logs = [];
  const worker = createOwnerWorker({ now: () => clock.now, log: (...entry) => logs.push(entry) });
  const db = createOwnerDatabase(pool);

  const browser = () => {
    const cookies = new Map();
    const send = async (method, path, body, headers = {}) => {
      const response = await worker.fetch(new Request(`${ORIGIN}/api/owner/${path}`, {
        method, body: body && JSON.stringify(body),
        headers: {
          ...(body ? { "Content-Type": "application/json", Origin: ORIGIN } : {}),
          Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; "), ...headers
        }
      }), {
        config: await loadOwnerConfig({ env: name => settings[name], siteUrl: "http://liora.example", deployContext }),
        openDatabase: () => db
      });
      for (const line of response.headers.getSetCookie()) {
        const [name, value] = line.split(";")[0].split("=");
        if (value) cookies.set(name, value); else cookies.delete(name);
      }
      const json = response.headers.get("content-type").startsWith("application/json");
      return { status: response.status, headers: response.headers, body: json ? await response.json() : await response.text() };
    };
    return { cookies, get: path => send("GET", path), post: (path, body = {}, headers) => send("POST", path, body, headers) };
  };
  return { pool, db, settings, clock, logs, browser };
}
