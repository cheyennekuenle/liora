import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { join } from "../members/public/records.js";
import { openState } from "../design-preview/public/assets/js/demo.js";
import { defaultWidgets } from "../design-preview/public/assets/js/model.js";
import { comparison, trends, weeklyReview } from "../design-preview/public/infinity/tools/insights.js";
import { createSite } from "../test-support/member-fixture.mjs";

const memberPath = "/infinity/member";
const ownerPath = "/infinity/owner";
const vault = "/api/vault/member";
const resources = ["access", "workspace.js", "insights.js", "layouts.js"];
const totals = (tasks = 0, minutes = 0, rituals = 0, stars = 0, pages = 0) => ({ tasks, minutes, rituals, stars, pages });

async function expectAccess(browser, path, status) {
  for (const resource of resources) {
    const result = await browser.get(`${path}/${resource}`);
    assert.equal(result.status, status, `${path}/${resource}`);
    assert.match(result.headers.get("cache-control"), /no-store/u);
    if (status === 200 && resource.endsWith(".js")) {
      assert.match(result.headers.get("content-type"), /javascript/u);
      assert.equal(result.headers.get("x-content-type-options"), "nosniff");
    }
  }
  const { body } = await browser.get(`${path}/access`);
  const binding = { "X-Liora-Workspace": body.workspace ?? "unbound" };
  assert.equal((await browser.get(`${path}/layouts`, binding)).status, status);
  if (status !== 200) assert.equal((await browser.post(`${path}/layouts`, { action: "save" }, binding)).status, status);
}

const workspaceBinding = async (browser, path = memberPath) => ({
  "X-Liora-Workspace": (await browser.get(`${path}/access`)).body.workspace
});

test("Infinity tools require the correct authenticated account and a currently open entitlement", async () => {
  const site = await createSite();
  const owner = await site.owner();
  const celestial = (await site.member("celestial@example.com")).browser;
  const infinity = await site.member("infinity@example.com", "infinity_year");
  const awaiting = (await site.buyAndJoin("awaiting@example.com", { plan: "infinity_month" })).browser;
  const unpaid = (await site.earlyAccount("unpaid@example.com")).browser;
  await expectAccess(owner, ownerPath, 200);
  await expectAccess(owner, memberPath, 401);
  await expectAccess(celestial, memberPath, 403);
  await expectAccess(infinity.browser, memberPath, 200);
  await expectAccess(infinity.browser, ownerPath, 401);
  await expectAccess(awaiting, memberPath, 403);
  await expectAccess(unpaid, memberPath, 403);
  await expectAccess(site.browser(), memberPath, 401);
  assert.equal((await celestial.get(`${memberPath}/workspace.js?tier=infinity`, { "X-Liora-Tier": "infinity" })).status, 403);
  assert.equal((await infinity.browser.post(`${memberPath}/access`, { tier: "infinity" })).status, 503);
  assert.equal((await infinity.browser.get("/assets/js/infinity/tools/workspace.js")).status, 503);
  assert.equal((await celestial.get(vault)).status, 200);

  const { paidThrough } = (await infinity.browser.get("/api/members/status")).body.membership;
  site.clock.now = paidThrough - 60000;
  const renewedSession = (await site.signIn(infinity)).browser;
  await expectAccess(renewedSession, memberPath, 200);
  site.clock.now = paidThrough;
  await expectAccess(renewedSession, memberPath, 403);
  assert.equal((await renewedSession.get(vault)).status, 403);
  site.clock.now += 86400000;
  await expectAccess(renewedSession, memberPath, 401);
});

test("feature access is bound to the same workspace and saved records remain account-scoped", async () => {
  const site = await createSite();
  const a = (await site.member("first@example.com", "infinity_month")).browser;
  const b = (await site.member("second@example.com", "infinity_year")).browser;
  const owner = await site.owner();
  const title = "Private task fixture";
  const saved = await a.post(vault, { changes: [{ key: "tasks:one", base: 0, value: {
    at: 0, item: { id: "one", title, done: true, doneOn: "2027-01-15" }
  } }] });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.saved.length, 1);

  const aVault = (await a.get(vault)).body;
  const { workspace } = (await a.get(`${memberPath}/access`)).body;
  const bAccess = (await b.get(`${memberPath}/access?workspace=${workspace}`)).body;
  assert.deepEqual({ workspace }, { workspace: aVault.name });
  assert.deepEqual(bAccess, { workspace: (await b.get(vault)).body.name });
  assert.notEqual(bAccess.workspace, workspace);
  assert.notEqual((await owner.get(`${ownerPath}/access`)).body.workspace, workspace);
  assert.deepEqual((await b.get(vault)).body.records, []);
  const { state } = join(new Map(aVault.records.map(record => [record.key, record.value])));
  assert.equal(state.tasks[0].title, title);
  assert.deepEqual(comparison(state, "2027-01-15", 7).recent.totals, totals(1));
  assert.equal((await a.get(vault)).body.version, aVault.version);
});

test("public deploy previews fail closed even on direct requests for the tools", async () => {
  const site = await createSite({ deployContext: "deploy-preview" });
  const owner = await site.owner();
  await expectAccess(owner, ownerPath, 503);
  await expectAccess(site.browser(), memberPath, 503);
});

test("layout presets are encrypted, persist across devices and stay separate from ordinary saving", async () => {
  const site = await createSite();
  const member = await site.member("layout@example.com", "infinity_month");
  const other = (await site.member("other-layout@example.com", "infinity_year")).browser;
  const owner = await site.owner();
  const path = `${memberPath}/layouts`;
  const binding = await workspaceBinding(member.browser);
  const name = "Evening setup fixture";
  const layout = defaultWidgets().reverse();
  layout[0] = { ...layout[0], on: true, size: "wide" };
  const draft = { action: "save", version: 0, name: ` ${name} `, widgets: layout };
  const initial = await member.browser.get(path, binding);
  assert.deepEqual(initial.body, { version: 0, presets: [] });
  assert.equal((await member.browser.get(path)).status, 403);
  assert.equal((await member.browser.post(path, draft, { ...binding, Origin: "https://other.example" })).status, 400);
  assert.equal((await member.browser.post(path, { ...draft, widgets: [layout[0]] }, binding)).status, 400);
  assert.equal((await other.post(path, draft, binding)).status, 403);
  assert.equal((await other.get(path, binding)).status, 403);
  assert.deepEqual((await other.get(path, await workspaceBinding(other))).body, { version: 0, presets: [] });

  const saved = await member.browser.post(path, draft, binding);
  assert.equal(saved.status, 200);
  const { version, presets: [preset] } = saved.body;
  assert.equal(version, 1);
  assert.deepEqual(preset, { id: preset.id, name, widgets: layout });
  const secondDevice = (await site.signIn(member)).browser;
  assert.deepEqual(await workspaceBinding(secondDevice), binding);
  assert.deepEqual((await secondDevice.get(path, binding)).body, saved.body);
  assert.deepEqual((await owner.get(`${ownerPath}/layouts`, await workspaceBinding(owner, ownerPath))).body, { version: 0, presets: [] });

  // General workspace saving neither exposes nor overwrites the separate vault.
  const base = await member.browser.get(vault);
  assert.deepEqual(base.body.records, []);
  await member.browser.post(vault, { changes: [{ key: "presets", base: 0, value: { presets: [] } }] });
  assert.deepEqual((await member.browser.get(path, binding)).body, saved.body);
  const { rows } = await site.pg.query("SELECT vault_id, record_id, encode(ciphertext,'escape') AS ciphertext FROM liora_vault_records WHERE vault_id LIKE 'preset:%'");
  assert.equal(rows.length, 1);
  assert.doesNotMatch(JSON.stringify(rows), /Evening setup fixture|"widgets"/u);

  assert.equal((await secondDevice.post(path, { ...draft, version, name }, binding)).body.error, "duplicate_name");
  const requests = await Promise.all([
    member.browser.post(path, { ...draft, version, name: "Morning" }, binding),
    secondDevice.post(path, { action: "delete", id: preset.id, version }, binding)
  ]);
  assert.deepEqual(requests.map(result => result.status).sort(), [200, 409]);
  const latest = requests.find(result => result.status === 200).body;
  assert.deepEqual(requests.find(result => result.status === 409).body, { error: "stale_layouts", ...latest });
  assert.deepEqual((await secondDevice.get(path, binding)).body, latest);
});

test("the additive vault migration preserves existing scopes and permits only the new preset scopes", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const migrations = new URL("../netlify/database/migrations/", import.meta.url);
  const apply = async name => db.exec(await readFile(new URL(name, migrations), "utf8"));
  const insert = id => db.query(`INSERT INTO liora_vaults(vault_id, key_id, key_nonce, wrapped_key, created_at)
    VALUES($1, 'fixture', decode(repeat('00',12),'hex'), decode(repeat('00',48),'hex'), 0)`, [id]);
  const member = "member:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  await apply("0005_encrypted-storage.sql");
  await insert("owner");
  await insert(member);
  await assert.rejects(insert("preset:owner"), { code: "23514" });
  await apply("0006_infinity-layout-presets.sql");
  await insert("preset:owner");
  await insert(`preset:${member}`);
  await assert.rejects(insert("preset:somebody"), { code: "23514" });
  assert.deepEqual((await db.query("SELECT vault_id FROM liora_vaults ORDER BY vault_id")).rows.map(row => row.vault_id),
    [member, "owner", `preset:${member}`, "preset:owner"]);
});

test("comparisons use adjacent inclusive windows and only existing dated activity", () => {
  const state = openState();
  state.tasks = [{ done: true, doneOn: "2028-03-01" }, { done: true, doneOn: "2028-02-23" },
    { done: true, doneOn: "2028-02-22" }, { done: false, doneOn: "2028-02-25" }];
  state.focus.log = [{ date: "2028-02-29", minutes: 25 }, { date: "2028-03-02", minutes: 60 }];
  state.rituals = [{ kept: ["2028-02-16", "2028-02-23"] }];
  state.goals = [{ steps: [{ done: true, doneOn: "2028-02-29" }, { done: true, doneOn: null }] }];
  state.journal = [{ date: "2028-02-29", text: "Reflection" }, { date: "2028-03-01", text: "  " }];
  const before = structuredClone(state);
  assert.deepEqual(comparison(state, "2028-03-01", 7), {
    recent: { start: "2028-02-24", end: "2028-03-01", totals: totals(1, 25, 0, 1, 1) },
    previous: { start: "2028-02-17", end: "2028-02-23", totals: totals(2, 0, 1) }
  });
  assert.deepEqual(comparison(state, "2028-03-01", 14).recent.totals, totals(3, 25, 1, 1, 1));
  assert.deepEqual(comparison(state, "2028-03-01", 28).recent.totals, totals(3, 25, 2, 1, 1));
  assert.deepEqual(state, before);
});

test("trends and weekly review use completed calendar periods and current follow-ups", () => {
  const state = openState();
  state.focus.log = [{ date: "2028-02-27", minutes: 18 }, { date: "2028-02-28", minutes: 12 }];
  state.tasks = [{ date: "2028-02-27", done: false, title: "Reschedule" }, { date: "2028-03-01", done: false, title: "Today" }];
  state.goals = [{ steps: [{ done: false, title: "Send draft" }] }];
  const now = "2028-03-01";
  const weeks = trends(state, now, "week"), months = trends(state, now, "month");
  assert.equal(weeks.length, 6);
  assert.equal(months.length, 6);
  assert.deepEqual(weeks[0], { start: "2028-02-21", end: "2028-02-27", totals: totals(0, 18) });
  assert.deepEqual(months[0], { start: "2028-02-01", end: "2028-02-29", totals: totals(0, 30) });
  assert.equal(months[2].end, "2027-12-31");
  assert.deepEqual(weeklyReview(state, now), { week: weeks[0], overdue: 1, nextMilestone: "Send draft" });
  const empty = weeklyReview(openState(), "2028-02-28");
  assert.deepEqual(empty, { week: { ...weeks[0], totals: totals() }, overdue: 0, nextMilestone: null });
});
