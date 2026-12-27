/**
 * Encrypted storage with one vault for each person.
 *
 * A vault has its own random key, stored only in encrypted form. Every record
 * is encrypted separately and bound to its vault, its name and its version, so
 * a row cannot be read, moved, swapped or rolled back from the database alone.
 * Liora's server holds the outer key: this is not end-to-end encryption.
 */
import { readBody, reply } from "../billing/http.mjs";
import { closedResponse } from "../security/closed-response.mjs";
import { keyedDigest, seal, sealText, unseal, unsealText } from "./seal.mjs";

const BASE = "/api/vault";
const BODY_LIMIT = 2 * 1024 * 1024;
const PAGE_BYTES = 2 * 1024 * 1024;
export const LIMITS = Object.freeze({ changes: 200, value: 200000, records: 20000 });
const KEY = /^[a-z]{1,20}(?::[A-Za-z0-9_-]{1,64})?$/u;

const wrapContext = vaultId => `liora:vault:v1:${vaultId}:key`;
const recordContext = (vaultId, recordId, version) => `liora:vault:v1:${vaultId}:record:${recordId}:${version}`;

export function createVault({ db, keys, vaultId, now }) {
  const recordIdOf = key => keyedDigest(keys.lookup, `record:${vaultId}:${key}`);
  const importKey = raw => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

  async function openKey(row) {
    if (row.key_id !== keys.keyId) throw new Error("Vault key unavailable");
    return importKey(await unseal(keys.vault, wrapContext(vaultId), { nonce: row.key_nonce, ciphertext: row.wrapped_key }));
  }
  async function readRecord(key, row) {
    const text = await unsealText(key, recordContext(vaultId, row.record_id, row.version), row);
    const [name, value] = JSON.parse(text);
    return { key: name, version: row.version, value };
  }

  return {
    /** Everything saved after `since`, oldest change first. Deleted records come back as null. */
    async pull(since) {
      const [vault] = await db.sql("SELECT * FROM liora_vaults WHERE vault_id = ?1", vaultId);
      // Lets a browser tab tell one account from another without naming either.
      const name = (await keyedDigest(keys.lookup, `vault-name:${vaultId}`)).slice(0, 24);
      if (!vault) return { name, version: 0, records: [], more: false };
      const rows = await db.sql(`
        SELECT record_id, version, nonce, ciphertext FROM (
          SELECT *, SUM(length(ciphertext)) OVER (ORDER BY version) - length(ciphertext) AS before
          FROM liora_vault_records WHERE vault_id = ?1 AND version > ?2
        ) AS page WHERE before < ${PAGE_BYTES} ORDER BY version LIMIT 1000
      `, vaultId, since);
      const key = await openKey(vault);
      const version = rows.at(-1)?.version ?? vault.version;
      return { name, version, records: await Promise.all(rows.map(row => readRecord(key, row))), more: version < vault.version };
    },

    /**
     * Saves each change whose `base` is still the stored version. Any other is
     * answered with what is stored now, so the device can combine the two.
     */
    push: changes => db.transaction(`vault:${vaultId}`, async tx => {
      let [vault] = await tx("SELECT * FROM liora_vaults WHERE vault_id = ?1", vaultId);
      if (!vault) {
        const wrapped = await seal(keys.vault, wrapContext(vaultId), crypto.getRandomValues(new Uint8Array(32)));
        [vault] = await tx(`INSERT INTO liora_vaults(vault_id, key_id, key_nonce, wrapped_key, created_at)
          VALUES(?1, ?2, ?3, ?4, ?5) RETURNING *`, vaultId, keys.keyId, wrapped.nonce, wrapped.ciphertext, now);
      }
      const key = await openKey(vault), saved = [], conflicts = [];
      let { version } = vault;
      let [{ total }] = await tx("SELECT COUNT(*) AS total FROM liora_vault_records WHERE vault_id = ?1", vaultId);
      for (const change of changes) {
        const recordId = await recordIdOf(change.key);
        const [stored] = await tx("SELECT record_id, version, nonce, ciphertext FROM liora_vault_records WHERE vault_id = ?1 AND record_id = ?2", vaultId, recordId);
        if ((stored?.version ?? 0) !== change.base) {
          conflicts.push(stored ? await readRecord(key, stored) : { key: change.key, version: 0, value: null });
          continue;
        }
        if (!stored && (total += 1) > LIMITS.records) throw new RangeError("Vault is full");
        version += 1;
        const { nonce, ciphertext } = await sealText(key, recordContext(vaultId, recordId, version), JSON.stringify([change.key, change.value]));
        await tx(`INSERT INTO liora_vault_records(vault_id, record_id, version, nonce, ciphertext, updated_at)
          VALUES(?1, ?2, ?3, ?4, ?5, ?6)
          ON CONFLICT (vault_id, record_id) DO UPDATE SET version = excluded.version, nonce = excluded.nonce,
            ciphertext = excluded.ciphertext, updated_at = excluded.updated_at`,
        vaultId, recordId, version, nonce, ciphertext, now);
        saved.push({ key: change.key, version });
      }
      if (saved.length) await tx("UPDATE liora_vaults SET version = ?2 WHERE vault_id = ?1", vaultId, version);
      return { saved, conflicts };
    })
  };
}

/** The changes in a request body, or null when anything about them is unexpected. */
async function readChanges(request, origin) {
  if (request.headers.get("origin") !== origin || !/^application\/json(?:;|$)/iu.test(request.headers.get("content-type") ?? "")) return null;
  const body = await readBody(request, BODY_LIMIT);
  if (body === null) return null;
  try {
    const { changes } = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    if (!Array.isArray(changes) || changes.length < 1 || changes.length > LIMITS.changes) return null;
    const names = new Set();
    for (const { key, base, value } of changes) {
      if (typeof key !== "string" || !KEY.test(key) || names.has(key) || !Number.isSafeInteger(base) || base < 0) return null;
      if (typeof value !== "object" || Array.isArray(value) || JSON.stringify(value).length > LIMITS.value) return null;
      names.add(key);
    }
    return changes;
  } catch {
    return null;
  }
}

/**
 * `whose(scope, request)` returns { vaultId } for someone who may use a vault,
 * or { status, error }. The vault is never named by the request.
 */
export function createVaultWorker({ now: clock = Date.now, log = (event, details) => console.error(JSON.stringify({ event, ...details })) } = {}) {
  async function route(request, { config, openDatabase, whose }) {
    const url = new URL(request.url), scope = url.pathname.startsWith(`${BASE}/`) && url.pathname.slice(BASE.length + 1);
    if (!["owner", "member"].includes(scope) || !["GET", "POST"].includes(request.method)) return null;
    if (!config.live) return reply(503, { error: "elsewhere" });
    if (!config.keys) return reply(503, { error: "closed" });
    const now = clock(), found = await whose(scope, request, now);
    if (!found.vaultId) return reply(found.status, { error: found.error });
    const vault = createVault({ db: openDatabase(), keys: config.keys, vaultId: found.vaultId, now });

    if (request.method === "GET") {
      const since = Number(url.searchParams.get("since") ?? 0);
      return Number.isSafeInteger(since) && since >= 0 ? reply(200, await vault.pull(since)) : reply(400, { error: "invalid_request" });
    }
    const changes = await readChanges(request, config.rp.origin);
    if (!changes) return reply(400, { error: "invalid_request" });
    try {
      return reply(200, await vault.push(changes));
    } catch (error) {
      if (error instanceof RangeError) return reply(409, { error: "full" });
      throw error;
    }
  }
  return {
    async fetch(request, setup) {
      try {
        return await route(request, setup) ?? closedResponse(request.method);
      } catch (error) {
        log("vault_request_failed", { name: error?.name, code: error?.code });
        return closedResponse(request.method);
      }
    }
  };
}
