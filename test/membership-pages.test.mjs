import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { CHECKOUT_OPEN, JOIN_URL, PLANS } from "../site/assets/plans.js";

const site = new URL("../site/", import.meta.url);
const read = name => readFile(new URL(name, site), "utf8");
const files = (await readdir(site, { recursive: true })).filter(name => /\.(html|js|css|svg)$/u.test(name));

test("the four approved payment links are connected to the right plans", () => {
  assert.deepEqual(PLANS, {
    celestial: {
      name: "Celestial",
      month: { price: "$9.99", checkout: "https://buy.stripe.com/8x2fZh844b8V1qv4UOeZ209" },
      year: { price: "$79.99", perMonth: "$6.67", checkout: "https://buy.stripe.com/aFabJ1gAA90N0mrcngeZ208" }
    },
    infinity: {
      name: "Infinity",
      month: { price: "$19.99", checkout: "https://buy.stripe.com/dRm8wPgAAdh36KP1ICeZ207" },
      year: { price: "$159.99", perMonth: "$13.33", checkout: "https://buy.stripe.com/9B6dR9dooccZc59drkeZ206" }
    }
  });
});

// Changing this is the owner's launch decision. See docs/phase-3-billing.md.
test("live checkout is open, as the owner approved on 2026-12-27", () => {
  assert.equal(CHECKOUT_OPEN, true);
});

test("the front page leads to memberships and to signing in, never straight to an account", async () => {
  const page = await read("index.html");
  assert.match(page, /href="\/pricing">Choose a Membership</u);
  assert.match(page, /href="\/members\/">Sign in</u);
  assert.doesNotMatch(page, /Create an account|members\/join/iu);
  assert.match(page, /href="\/pricing">See memberships</u);
});

test("public pages describe each membership and use the customer sign-in door", async () => {
  const home = await read("index.html"), pricing = await read("pricing.html");
  for (const page of [home, pricing]) {
    assert.match(page, /href="\/">Liora/u);
    assert.match(page, /href="\/members\/">(?:Member sign in|Sign in)/u);
    assert.match(page, /<h2>Celestial<\/h2>/u);
    assert.match(page, /<h2>Infinity<\/h2>/u);
    assert.match(page, /Everything in Celestial/u);
  }
  assert.match(pricing, /Period comparisons and weekly or monthly productivity trends<\/th><td>—<\/td><td>Included/u);
  assert.match(pricing, /Saved dashboard layout presets with reset and restore<\/th><td>—<\/td><td>Included/u);
  assert.match(pricing, /Guided weekly review with suggested next steps<\/th><td>—<\/td><td>Included/u);
  assert.doesNotMatch(pricing, /None yet/u);
});

test("buyers returning from Stripe go on to create their account, and those signed in connect the purchase", async () => {
  const script = await read("assets/activate.js");
  assert.match(script, /if \(status === 200\) show\("email-form"\);\nelse if \(status === 401 \|\| status === 503\) location\.replace\(JOIN_URL\);/u);
  assert.equal(JOIN_URL, "/members/join/");
});

test("published files contain no keys, storage use, inline code or card fields", async () => {
  for (const name of files) {
    const text = await read(name);
    assert.doesNotMatch(text, /(?:sk|rk|pk)_(?:live|test)_|whsec_|LIORA_STRIPE/u, name);
    assert.doesNotMatch(text, /localStorage|sessionStorage|document\.cookie|innerHTML|URLSearchParams/u, name);
    if (name.endsWith(".html")) {
      assert.doesNotMatch(text, /<script(?![^>]*src=)|<style|\sstyle=|\son\w+=|cc-number|cardnumber/iu, name);
    }
  }
});

test("static pages are protected and everything else still reaches the closed Worker", async () => {
  const toml = await readFile(new URL("../netlify.toml", import.meta.url), "utf8");
  assert.match(toml, /default-src 'none'; script-src 'self'/u);
  assert.match(toml, /X-Robots-Tag = "noindex, nofollow"/u);
  assert.match(toml, /publish = "site"/u);
  const { default: handler, config } = await import("../netlify/functions/worker.mjs");
  const { config: api } = await import("../netlify/functions/owner-api.mjs");
  const { config: pages } = await import("../netlify/functions/owner-pages.mjs");
  const { config: infinity } = await import("../netlify/functions/infinity.mjs");
  const customers = ["/api/members/*", "/api/vault/*", "/api/administration/*", "/api/billing/*", "/members", "/members/*", "/administration", "/administration/*", "/owner-login", "/owner-login/*"];
  assert.deepEqual(config, { path: "/*", excludedPath: [api.path, ...pages.path, ...customers, infinity.path], preferStatic: true });
  assert.equal((await handler(new Request("https://liora.invalid/api/billing/stripe/webhook", { method: "POST" }))).status, 503);
});
