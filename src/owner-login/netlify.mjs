/** Connects the owner's separate login to Netlify. */
import { readFile } from "node:fs/promises";
import { getDatabase } from "@netlify/database";
import { loadOwnerConfig } from "../owner/config.mjs";
import { createOwnerDatabase } from "../owner/database.mjs";
import { createOwnerLogin } from "./worker.mjs";

let database = null;
const openDatabase = () => (database ??= createOwnerDatabase(getDatabase().pool));
// The root is passed in for the bundler's sake. See src/owner/netlify.mjs.
const readFrom = root => name => readFile(`${root}/owner-login/public/${name}`);

export async function ownerLogin(request, context) {
  const env = name => Netlify.env.get(name);
  const config = await loadOwnerConfig({ env, siteUrl: context.site.url, deployContext: context.deploy.context });
  return createOwnerLogin({ read: readFrom(process.cwd()) }).fetch(request, { config, env, openDatabase });
}
