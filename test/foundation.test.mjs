import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker from "../src/index.mjs";

const base = "https://liora.invalid";

for (const path of ["/", "/api/tasks", "/api/auth/login", "/api/notes", "/manifest.webmanifest", "/service-worker.js", "/healthz", "/unknown?private=example"]) {
  test(`fail closed: GET ${path}`, async () => {
    const response = await worker.fetch(new Request(base + path));
    assert.equal(response.status, 503);
    assert.equal(await response.text(), "Liora is not yet available.\n");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("set-cookie"), null);
  });
}

for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]) {
  test(`fail closed: ${method}`, async () => {
    const response = await worker.fetch(new Request(base + "/api/tasks", { method }));
    assert.equal(response.status, 503);
    assert.equal(await response.text(), method === "HEAD" ? "" : "Liora is not yet available.\n");
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(response.headers.get("set-cookie"), null);
  });
}

test("security headers are present and deny active content", async () => {
  const response = await worker.fetch(new Request(base));
  const h = response.headers;
  assert.equal(h.get("content-security-policy"), "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  assert.equal(h.get("strict-transport-security"), "max-age=31536000");
  assert.equal(h.get("x-content-type-options"), "nosniff");
  assert.equal(h.get("x-frame-options"), "DENY");
  assert.equal(h.get("referrer-policy"), "no-referrer");
  assert.equal(h.get("permissions-policy"), "camera=(), microphone=(), geolocation=()");
  assert.equal(h.get("cross-origin-resource-policy"), "same-origin");
  assert.equal(h.get("cross-origin-opener-policy"), "same-origin");
  assert.equal(h.get("x-robots-tag"), "noindex, nofollow");
});

test("request values and supplied environment are never exposed", async () => {
  const request = new Request(base + "/?token=private-query", {
    method: "POST",
    headers: { Authorization: "Bearer private-header", "Content-Type": "text/plain" },
    body: "private-body"
  });
  const response = await worker.fetch(request, { SECRET: "private-environment" });
  const text = (await response.text()) + JSON.stringify([...response.headers]);
  for (const value of ["private-query", "private-header", "private-body", "private-environment"]) {
    assert.ok(!text.includes(value));
  }
});

test("deployment routes, preview URLs and bindings are disabled or absent", async () => {
  const config = JSON.parse(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(config.name, "liora-productivity");
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  for (const key of ["routes", "route", "account_id", "d1_databases", "kv_namespaces", "r2_buckets", "services", "assets", "vars", "env", "triggers"]) assert.ok(!(key in config));
});

// Only the owner's sign-in uses these: Postgres, passkey verification, authenticator codes and a QR code.
test("project has only the approved dependencies and no deployment script", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.private, true);
  assert.deepEqual(Object.keys(pkg.dependencies), ["@netlify/database", "@simplewebauthn/server", "otplib", "uqr"]);
  assert.deepEqual(Object.keys(pkg.devDependencies), ["@electric-sql/pglite"]);
  for (const version of Object.values({ ...pkg.dependencies, ...pkg.devDependencies })) assert.match(version, /^\d+\.\d+\.\d+$/u);
  assert.deepEqual(Object.keys(pkg.scripts).sort(), ["check", "test"]);
});
