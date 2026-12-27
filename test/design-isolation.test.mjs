// The design preview must never loosen the fail-closed service.
import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import live from "../netlify/functions/worker.mjs";

const root = new URL("../design-preview/public/", import.meta.url);
const files = (await readdir(root, { recursive: true })).filter((f) => /\.(js|html|css)$/.test(f));
const read = (f) => readFile(new URL(f, root), "utf8");
const toml = await readFile(new URL("../netlify.toml", import.meta.url), "utf8");

test("no address publishes the working app, and previews run the live site's own functions", () => {
  const [base, ...contexts] = toml.split(/^\[context\./m);
  assert.ok(!base.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n").includes("design-preview"));
  assert.equal(contexts.length, 1); assert.ok(contexts[0].startsWith("deploy-preview]"));
  const preview = contexts[0].split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.ok(!/functions\s*=/.test(preview)); assert.ok(!existsSync(new URL("../design-preview/functions", import.meta.url)));
  assert.deepEqual(preview.match(/design-preview\S*/g), ["design-preview/public/_headers"]);
  assert.match(base, /command = "npm run check"\n/); assert.match(base, /publish = "site"/);
});
test("unknown paths still reach the closed Worker", async () => {
  for (const path of ["/app/", "/system/", "/api/tasks", "/api/auth/login", "/anything"]) { const r = await live(new Request("https://liora.invalid" + path)); assert.equal(r.status, 503); assert.equal(r.headers.get("set-cookie"), null); }
});
test("design code makes no network calls and loads nothing from elsewhere", async () => {
  for (const f of files) {
    const text = (await read(f)).replaceAll("http://www.w3.org/2000/svg", "");
    assert.ok(!/https?:\/\//.test(text), `${f} refers to another origin`);
    assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\s*\(/.test(text), `${f} makes a network call`);
    assert.ok(!/innerHTML|insertAdjacentHTML|document\.write|\beval\(/.test(text), `${f} parses strings as markup`);
  }
});
test("pages are unlisted and offer no sign-up or checkout", async () => {
  for (const f of files.filter((x) => x.endsWith(".html"))) { const text = await read(f); assert.match(text, /noindex, nofollow/); assert.ok(!/<form|type="(password|email)"|stripe/i.test(text), f); assert.ok(!/<script(?![^>]*\ssrc=)/.test(text), `${f} has an inline script`); assert.ok(!/\sstyle="/.test(text), `${f} has an inline style`); }
});
test("security modules are not imported by the design", async () => { for (const f of files) assert.ok(!(await read(f)).includes("src/security"), f); });
