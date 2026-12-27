/** Connects the owner's pages and API to Netlify. Everything else is portable. */
import { readFile } from "node:fs/promises";
import { getDatabase } from "@netlify/database";
import { isOwnerSession } from "../billing/owner-session.mjs";
import { loadOwnerConfig } from "./config.mjs";
import { createOwnerDatabase } from "./database.mjs";
import { createOwnerPages } from "./pages.mjs";
import { createOwnerWorker } from "./worker.mjs";

// Each function lists its files in `includedFiles`. The root is passed in because
// the bundler would otherwise follow it and package the whole repository.
const FOLDERS = { owner: "owner/public", design: "design-preview/public" };
const readFrom = root => (folder, path) =>
  readFile(`${root}/${FOLDERS[folder]}${path.replace(/^\/owner\//u, "/")}`);

let database = null;
const openDatabase = () => (database ??= createOwnerDatabase(getDatabase().pool));

const loadConfig = context => loadOwnerConfig({
  env: name => Netlify.env.get(name), siteUrl: context.site.url, deployContext: context.deploy.context
});

const worker = createOwnerWorker();
export const ownerApi = async (request, context) =>
  worker.fetch(request, { config: await loadConfig(context), openDatabase });

/** `memberAccess` says whether a customer may have the workspace's scripts. */
export const ownerPages = (request, memberAccess) => createOwnerPages({
  read: readFrom(process.cwd()),
  isOwner: incoming => isOwnerSession(incoming, openDatabase(), Date.now()),
  memberAccess
}).fetch(request);
