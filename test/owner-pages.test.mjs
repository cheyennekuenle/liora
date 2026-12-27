// The live address serves the sign-in page to anyone and My Universe to the owner only.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { connectUniverse, createOwnerPages } from "../src/owner/pages.mjs";
import { config as live } from "../netlify/functions/owner-pages.mjs";

const ROOTS = { owner: new URL("../owner/public/", import.meta.url), design: new URL("../design-preview/public/", import.meta.url) };
const read = (folder, path) => readFile(new URL(path.replace(/^\/(?:owner\/)?/u, ""), ROOTS[folder]));
const pagesFor = (isOwner, access) => createOwnerPages({ read, isOwner, memberAccess: access && (async () => access), log: () => {} });
const DOOR = ["boot", "dom", "art", "model", "dates", "time"].map(name => `/assets/js/${name}.js`);
const stranger = pagesFor(async () => false), owner = pagesFor(async () => true);
const get = (pages, path, init) => pages.fetch(new Request(`https://liora.example${path}`, init));

test("My Universe opens only for the owner", async () => {
  for (const path of ["/universe", "/universe/"]) {
    const refused = await get(stranger, path);
    assert.deepEqual([refused.status, refused.headers.get("location"), await refused.text()], [303, "/owner/", ""]);
    assert.equal(refused.headers.get("cache-control"), "no-store");
    const opened = await get(owner, path), html = await opened.text();
    assert.equal(opened.status, 200);
    assert.equal(opened.headers.get("cache-control"), "private, no-store");
    assert.match(html, /data-door="universe"/u);
    assert.match(html, /src="\/owner\/universe\.js"/u);
  }
});

test("My Universe itself is served unchanged apart from the owner's controls", async () => {
  const original = (await read("design", "/universe/index.html")).toString();
  const added = connectUniverse(original).replace('<link rel="stylesheet" href="/owner/owner.css">\n<script type="module" src="/owner/universe.js"></script>\n', "");
  assert.equal(added, original);
});

test("a failed session check keeps My Universe closed", async () => {
  const response = await get(pagesFor(async () => { throw new Error("database"); }), "/universe/");
  assert.equal(response.status, 503);
});

test("every file the two pages need is served, and nothing else is", async () => {
  const design = (await readdir(ROOTS.design, { recursive: true, withFileTypes: true })).filter(f => f.isFile())
    .map(f => `${f.parentPath}/${f.name}`.split("design-preview/public")[1].replaceAll("//", "/"));
  for (const path of design) {
    const asset = path.startsWith("/assets/") && !path.endsWith(".txt");
    const workspace = path.endsWith(".js") && !DOOR.includes(path);
    assert.equal((await get(owner, path)).status, asset ? 200 : 503, path);
    assert.equal((await get(stranger, path)).status, !asset ? 503 : workspace ? 401 : 200, path);
  }
  for (const path of ["/", "/app/", "/pricing/", "/system/", "/universe/index.html", "/owner/index.html", "/owner/../src/index.mjs",
    "/assets/js/..%2f..%2findex.html", "/assets/js/nope.js", "/assets/css/", "/package.json"]) {
    assert.equal((await get(owner, path)).status, 503, path);
  }
  assert.equal((await get(owner, "/universe/", { method: "POST" })).status, 503);
});

test("the workspace's scripts are released only to the owner and to members with access", async () => {
  const no = async () => false, script = "/assets/js/app.js";
  for (const [pages, status] of [[pagesFor(no), 401], [pagesFor(no, "closed"), 403], [pagesFor(no, "open"), 200], [owner, 200]]) {
    for (const method of ["GET", "HEAD"]) {
      const { headers, status: given } = await get(pages, script, { method });
      assert.equal(given, status);
      assert.match(headers.get("cache-control"), /no-store/u);
      assert.equal(headers.get("netlify-cdn-cache-control"), null);
    }
  }
  const failing = createOwnerPages({ read, isOwner: no, memberAccess: async () => { throw new Error("database"); }, log: () => {} });
  assert.equal((await get(failing, script)).status, 503);
});

test("the sign-in pages use only scripts that are open to anyone", async () => {
  const pending = ["owner/public/owner.js", "members/public/members.js"].map(path => new URL(`../${path}`, import.meta.url)), seen = new Set();
  for (const file of pending) {
    for (const [, name] of (await readFile(file, "utf8")).matchAll(/from "(?:\/assets\/js|\.)\/([a-z-]+\.js)"/gu)) {
      if (!seen.has(name)) { seen.add(name); pending.push(new URL(`assets/js/${name}`, ROOTS.design)); }
    }
  }
  assert.deepEqual([...seen, "boot.js"].map(name => `/assets/js/${name}`).sort(), [...DOOR].sort());
});

test("the owner's pages keep the site's protections", async () => {
  for (const [path, type] of [["/owner/", "text/html"], ["/owner/owner.js", "text/javascript"], ["/assets/sky/elysian.webp", "image/webp"]]) {
    const { headers } = await get(stranger, path);
    assert.ok(headers.get("content-type").startsWith(type));
    assert.match(headers.get("content-security-policy"), /default-src 'none'; script-src 'self'; .*form-action 'none'; frame-ancestors 'none'$/u);
    assert.equal(headers.get("x-content-type-options"), "nosniff");
    assert.equal(headers.get("x-robots-tag"), "noindex, nofollow");
  }
});

test("the sign-in page has no inline code, outside addresses, saved secrets or personal details", async () => {
  for (const name of await readdir(ROOTS.owner)) {
    const text = await readFile(new URL(name, ROOTS.owner), "utf8");
    assert.doesNotMatch(text, /https?:\/\/|innerHTML|insertAdjacentHTML|document\.cookie|localStorage|sessionStorage\.(?:set|get)Item|@[a-z]+\.[a-z]/u, name);
    assert.doesNotMatch(text, /<script(?![^>]*\ssrc=)|\sstyle="|type="email"|stripe/iu, name);
  }
});

test("bundled folders exist", () => {
  const functions = new URL("../netlify/functions/", import.meta.url);
  for (const pattern of live.includedFiles) assert.ok(existsSync(new URL(pattern.replace("**", ""), functions)), pattern);
});
