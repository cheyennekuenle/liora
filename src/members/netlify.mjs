/** Connects customer accounts, billing and encrypted storage to Netlify. */
import { readFile } from "node:fs/promises";
import { getDatabase } from "@netlify/database";
import { isOwnerSession } from "../billing/owner-session.mjs";
import { createOwnerDatabase } from "../owner/database.mjs";
import { createAdministration } from "./administration.mjs";
import { connectBilling, createBillingDatabase, loadBillingEnv, membershipReader, registrationGate } from "./billing.mjs";
import { loadMemberConfig } from "./config.mjs";
import { createMemberDatabase } from "./database.mjs";
import { createMailer } from "./mailer.mjs";
import { createMemberPages } from "./pages.mjs";
import { readMemberSession } from "./session.mjs";
import { createMemberStore } from "./store.mjs";
import { createVaultWorker } from "./vault.mjs";
import { createMemberWorker } from "./worker.mjs";

const once = make => { let made = null; return () => (made ??= make()); };
const openDatabase = once(() => createMemberDatabase(getDatabase().pool));
const ownerDatabase = once(() => createOwnerDatabase(getDatabase().pool));
const billingDatabase = once(() => createBillingDatabase(getDatabase().pool));

/** Everything one request needs, decided by the server's own settings. */
export async function assemble({ env, siteUrl, deployContext, databases, send, askStripe }) {
  const config = await loadMemberConfig({ env, siteUrl, deployContext });
  const billingEnv = loadBillingEnv({ env, config, database: databases.billingDatabase });
  const membershipOf = membershipReader(billingEnv);
  const registration = registrationGate(billingEnv, askStripe);
  const mailer = config.mail && createMailer({ ...config.mail, host: config.rp.rpId, fetch: send });
  const sessions = () => (config.keys ? createMemberStore(databases.openDatabase()) : null);

  async function membership(request, now = Date.now()) {
    const session = sessions() && await readMemberSession(request, sessions(), now);
    if (!session) return { access: "signed_out" };
    const found = await membershipOf(session.accountId, now);
    return {
      access: found?.hasAccess === true ? "open" : "closed", accountId: session.accountId,
      state: found === "unavailable" ? found : found?.state ?? null
    };
  }
  const isOwner = (request, now = Date.now()) => isOwnerSession(request, databases.ownerDatabase(), now);
  /** The owner needs no membership. A customer needs a verified one, on every request. */
  async function whose(scope, request, now) {
    if (scope === "owner") return await isOwner(request, now) ? { vaultId: "owner" } : { status: 401, error: "sign_in_required" };
    const { access, accountId } = await membership(request, now);
    if (access === "open") return { vaultId: `member:${accountId}` };
    return access === "closed" ? { status: 403, error: "membership_required" } : { status: 401, error: "sign_in_required" };
  }
  return { config, billingEnv, billing: billingEnv !== null, membershipOf, registration, mailer, sessions, membership, isOwner, whose, ...databases };
}

export const setup = context => assemble({
  env: name => Netlify.env.get(name), siteUrl: context.site.url, deployContext: context.deploy.context,
  databases: { openDatabase, ownerDatabase, billingDatabase }
});

const members = createMemberWorker(), vaults = createVaultWorker(), administration = createAdministration();
export const memberApi = async (request, context) =>
  members.fetch(request, { ...await setup(context), waitUntil: promise => context.waitUntil(promise) });
export const vaultApi = async (request, context) => vaults.fetch(request, await setup(context));
export const administrationApi = async (request, context) => administration.fetch(request, await setup(context));
export async function billingApi(request, context) {
  const { billingEnv, sessions, mailer } = await setup(context);
  return connectBilling({ billingEnv, store: sessions(), mailer }).fetch(request, { waitUntil: promise => context.waitUntil(promise) });
}

// Each function lists its files in `includedFiles`. See src/owner/netlify.mjs.
const FOLDERS = { members: "members/public", design: "design-preview/public" };
const readFrom = root => (folder, path) => readFile(`${root}/${FOLDERS[folder]}${path}`);
export async function memberPages(request, context) {
  const { membership, isOwner } = await setup(context);
  return createMemberPages({
    read: readFrom(process.cwd()), membership: incoming => membership(incoming), isOwner: incoming => isOwner(incoming)
  }).fetch(request);
}
/** "signed_out", "closed" or "open", for the scripts served beside the owner's pages. */
export const memberAccess = async (request, context) => (await (await setup(context)).membership(request)).access;
