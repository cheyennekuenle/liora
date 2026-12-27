// Encrypted storage, account isolation, and two devices kept in step through the real API.
import test from "node:test";
import assert from "node:assert/strict";
import { createSaving } from "../members/public/saving.js";
import { join, merge, same, split } from "../members/public/records.js";
import { openState, sampleState } from "../design-preview/public/assets/js/demo.js";
import { completeState, defaultWidgets } from "../design-preview/public/assets/js/model.js";
import { createSite, NOW } from "../test-support/member-fixture.mjs";

const V = "/api/vault/member";
const change = (key, value, base = 0) => ({ key, base, value });
const looks = () => ({ theme: "midnight", motion: "auto", celebrate: true, widgets: defaultWidgets(), pomodoro: { work: 25, rest: 5, long: 15, rounds: 4, flow: true }, hidden: ["journey"] });
/** One open tab on one device, saving through the real server. */
function device(browser, { path = V, state = openState(), prefs = looks(), memory } = {}) {
  const d = { state: structuredClone(state), prefs: structuredClone(prefs), typing: false, offline: false, adopted: 0 };
  const answer = async run => { if (d.offline) return { ok: false, status: 0 }; const r = await run(); return { ...r.body, ok: r.status === 200, status: r.status }; };
  d.saving = createSaving({ read: () => d, adopt: next => { d.adopted += 1; d.state = completeState(next.state); if (next.prefs) d.prefs = next.prefs; }, busy: () => d.typing, memory,
    pull: since => answer(() => browser.get(`${path}?since=${since}`)), push: changes => answer(() => browser.post(path, { changes })) });
  d.sync = options => d.saving.sync(options);
  return d;
}
const task = (id, title, more = {}) => ({ id, title, date: "2027-01-15", time: "", area: "Home", note: "", north: false, done: false, doneOn: null, ...more });

test("every feature and preference survives being saved and opened on another device", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), phone = (await site.signIn(ada)).browser;
  const full = sampleState("2027-01-15"); full.source = "open"; full.name = "Ada"; full.intention = "Slow down";
  full.focus.active = { minutes: 25, title: "Draft", endsAt: NOW + 9e5, pausedWith: null, plan: { work: 25, rest: 5, long: 15, rounds: 4, flow: true }, phase: "work", round: 2 };
  full.stopwatch = { startedAt: NOW - 5000, held: 1200, laps: [300, 900], title: "Letters" };
  const a = device(ada.browser, { state: full }); assert.equal(await a.sync(), "saved");
  const b = device(phone); assert.equal(await b.sync(), "saved");
  assert.deepEqual(b.state, full); assert.deepEqual(b.prefs, a.prefs); assert.equal(await a.sync(), "saved"); assert.deepEqual(a.state, full);
});

test("changes, removals and new orders travel both ways", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), a = device(ada.browser), b = device((await site.signIn(ada)).browser);
  a.state.tasks.push(task("t1", "One"), task("t2", "Two"), task("t3", "Three")); await a.sync(); await b.sync();
  b.state.tasks.splice(1, 1); b.state.tasks[0].done = true; b.state.tasks.unshift(task("t0", "Zero")); b.state.countdowns.push({ id: "c1", title: "Lake", date: "2027-06-01", since: "2027-01-15", sky: "grove", pinned: true, note: "" }); b.prefs.theme = "pearl";
  await b.sync(); await a.sync();
  assert.deepEqual(a.state.tasks.map(t => [t.id, t.done]), [["t0", false], ["t1", true], ["t3", false]]); assert.equal(a.state.countdowns[0].pinned, true); assert.equal(a.prefs.theme, "pearl");
});

test("edits made at the same moment are combined, and no written words are lost", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), a = device(ada.browser), b = device((await site.signIn(ada)).browser);
  a.state.tasks.push(task("t1", "One")); a.state.journal.push({ id: "j1", date: "2027-01-15", time: "09:00", weather: "soft", text: "Rain." }); a.state.rituals.push({ id: "r1", title: "Walk", when: "day", kept: ["2027-01-14"] });
  a.state.goals.push({ id: "g1", title: "Swim", why: "", by: null, steps: [{ id: "s0", title: "Ten", done: false, doneOn: null }, { id: "s1", title: "Twenty", done: false, doneOn: null }] }); await a.sync(); await b.sync();
  a.offline = b.offline = true;
  a.state.tasks[0].title = "One, renamed"; a.state.journal[0].text = "Rain.\n\nFrom the desk."; a.state.rituals[0].kept.push("2027-01-15"); a.state.goals[0].steps[0].done = true; a.state.tasks.push(task("ta", "From A"));
  b.state.tasks[0].done = true; b.state.journal[0].text = "Rain.\n\nFrom the tram."; b.state.rituals[0].kept.push("2027-01-13"); b.state.goals[0].steps[1].done = true; b.state.tasks.push(task("tb", "From B"));
  assert.equal(await a.sync(), 0); assert.equal(a.saving.pending().length, 5); a.offline = b.offline = false;
  await a.sync(); await b.sync(); await a.sync(); assert.ok(same(a.state, b.state));
  assert.deepEqual([a.state.tasks[0].title, a.state.tasks[0].done], ["One, renamed", true]); assert.deepEqual(a.state.tasks.map(t => t.id).sort(), ["t1", "ta", "tb"]);
  assert.match(a.state.journal[0].text, /desk/u); assert.match(a.state.journal[0].text, /tram/u);
  assert.deepEqual([...a.state.rituals[0].kept].sort(), ["2027-01-13", "2027-01-14", "2027-01-15"]); assert.ok(a.state.goals[0].steps.every(s => s.done));
});

test("an edit outlives a removal, and one finished session is counted once", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), a = device(ada.browser), b = device((await site.signIn(ada)).browser);
  a.state.notes.push({ id: "n1", kind: "note", text: "Pears", date: "2027-01-15", pinned: false }); a.state.focus.active = { minutes: 25, title: "Draft", endsAt: NOW, pausedWith: null }; await a.sync(); await b.sync();
  a.state.notes = []; b.state.notes[0].text = "Pears and cheese"; for (const d of [a, b]) { d.state.focus.log.unshift({ id: "fsame", date: "2027-01-15", minutes: 25, title: "Draft" }); d.state.focus.active = null; }
  await a.sync(); await b.sync(); await a.sync();
  assert.equal(a.state.notes[0].text, "Pears and cheese"); assert.equal(a.state.focus.log.length, 1); assert.equal(b.state.focus.active, null);
});

test("nothing moves under someone who is typing, and it catches up afterwards", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), a = device(ada.browser), b = device((await site.signIn(ada)).browser);
  a.state.journal.push({ id: "j1", date: "2027-01-15", time: "09:00", weather: "soft", text: "Rain." }); await a.sync(); await b.sync();
  a.state.journal[0].text = "Rain. And wind."; await a.sync(); const before = b.adopted;
  b.typing = true; b.state.journal[0].text = "Rain. Then sun."; assert.equal(await b.sync({ fetchFirst: false }), "waiting"); assert.equal(b.adopted, before); assert.equal(b.state.journal[0].text, "Rain. Then sun.");
  b.typing = false; assert.equal(await b.sync(), "saved"); for (const part of ["wind", "sun"]) assert.ok(b.state.journal[0].text.includes(part));
});

test("a reload with unsaved changes keeps them, and a second save is never doubled", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), a = device(ada.browser); await a.sync();
  a.offline = true; a.state.tasks.push(task("t1", "Written offline")); assert.equal(await a.sync(), 0);
  const again = device(ada.browser, { state: a.state, prefs: a.prefs, memory: JSON.parse(JSON.stringify(a.saving.memory())) }); assert.equal(await again.sync(), "saved");
  // As if the first send had arrived but its answer had not.
  a.offline = false; assert.equal(await a.sync(), "saved"); assert.equal(a.state.tasks.length, 1);
});

test("a page too long to save is reported and does not hold back the rest", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), a = device(ada.browser), b = device((await site.signIn(ada)).browser);
  a.state.journal.push({ id: "j1", date: "2027-01-15", time: "", weather: "soft", text: "x".repeat(200000) }); a.state.tasks.push(task("t1", "Still saved"));
  assert.equal(await a.sync(), "long"); await b.sync(); assert.equal(b.state.tasks.length, 1); assert.equal(b.state.journal.length, 0);
});

test("customers and the owner never see or touch one another's data", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), eve = await site.member("eve@example.com"), owner = await site.owner();
  await ada.browser.post(V, { changes: [change("journal:j1", { at: 0, item: { id: "j1", text: "Ada's page" } })] });
  await owner.post("/api/vault/owner", { changes: [change("journal:j1", { at: 0, item: { id: "j1", text: "The owner's page" } })] });
  const seen = async (b, path = V) => (await b.get(path)).body.records.map(r => r.value.item.text);
  assert.deepEqual(await seen(eve.browser), []); assert.deepEqual(await seen(ada.browser), ["Ada's page"]); assert.deepEqual(await seen(owner, "/api/vault/owner"), ["The owner's page"]);
  assert.equal((await eve.browser.post(V, { changes: [change("journal:j1", { at: 0, item: { id: "j1", text: "Eve" } })] })).body.saved.length, 1); assert.deepEqual(await seen(ada.browser), ["Ada's page"]);
  assert.equal((await site.browser().get(V)).status, 401); assert.equal((await site.browser().get("/api/vault/owner")).status, 401);
  const [{ id }] = (await site.pg.query("SELECT account_id AS id FROM liora_members ORDER BY created_at LIMIT 1")).rows;
  for (const path of [`${V}?account=${id}`, `/api/vault/member:${id}`, `/api/vault/member/${id}`]) assert.ok(!JSON.stringify((await eve.browser.get(path)).body).includes("Ada's page"), path);
});

test("the database holds nothing readable, and altered, moved or rolled-back rows do not open", async () => {
  const site = await createSite(), ada = await site.member("ada@example.com"), eve = await site.member("eve@example.com"), page = "A very private sentence";
  const save = (who, key, text, base) => who.browser.post(V, { changes: [change(key, { at: 0, item: { id: "x", text } }, base)] }); await save(ada, "journal:x", page); await save(eve, "journal:x", "Eve's own");
  const q = (sql, p) => site.pg.query(sql, p), dump = async () => JSON.stringify((await q("SELECT vault_id, record_id, encode(ciphertext,'escape') AS c FROM liora_vault_records")).rows);
  assert.ok(!(await dump()).includes(page)); assert.ok(!(await dump()).includes("journal")); assert.equal((await ada.browser.get(V)).status, 200);
  const [mine, hers] = (await q("SELECT * FROM liora_vault_records ORDER BY vault_id")).rows, set = (row, values) => q("UPDATE liora_vault_records SET ciphertext=$1, nonce=$2, version=$3 WHERE vault_id=$4 AND record_id=$5", [values.ciphertext, values.nonce, values.version, row.vault_id, row.record_id]);
  const people = new Map(await Promise.all([ada, eve].map(async p => [(await p.browser.get(V)).body.records[0].value.item.text, p]))), first = mine.vault_id, status = async () => [...(await Promise.all([...people.values()].map(async p => (await p.browser.get(V)).status)))].sort();
  await set(mine, hers); assert.deepEqual(await status(), [200, 503]);
  const bent = new Uint8Array(mine.ciphertext); bent[0] ^= 1; await set(mine, { ...mine, ciphertext: bent }); assert.deepEqual(await status(), [200, 503]);
  await set(mine, { ...mine, version: 7 }); assert.deepEqual(await status(), [200, 503]); await set(mine, mine); assert.deepEqual(await status(), [200, 200]); assert.ok(first);
  site.env.LIORA_DATA_KEY = "another-long-random-value-0123456789-abcdef"; assert.equal((await (await site.owner()).get("/api/vault/owner")).status, 200);
});

test("another encryption key opens nothing", async () => {
  const site = await createSite(), owner = await site.owner(); await owner.post("/api/vault/owner", { changes: [change("look", { theme: "grove" })] });
  site.env.LIORA_DATA_KEY = "another-long-random-value-0123456789-abcdef"; assert.equal((await owner.get("/api/vault/owner")).status, 503);
  assert.equal((await owner.post("/api/vault/owner", { changes: [change("look", { theme: "pearl" })] })).status, 503);
});

test("two saves based on the same version cannot both win, even together", async () => {
  const site = await createSite(), owner = await site.owner(), post = value => owner.post("/api/vault/owner", { changes: [change("look", { value })] });
  const answers = (await Promise.all([1, 2, 3, 4, 5].map(post))).map(r => r.body); assert.equal(answers.filter(a => a.saved.length === 1).length, 1); assert.equal(answers.filter(a => a.conflicts.length === 1).length, 4);
  const { records, version } = (await owner.get("/api/vault/owner")).body; assert.deepEqual([records.length, version], [1, 1]);
});

test("malformed and oversized saves are refused whole", async () => {
  const site = await createSite(), owner = await site.owner(), ok = change("look", { a: 1 });
  for (const changes of [[], "x", [{ ...ok, key: "../look" }], [{ ...ok, key: "Look" }], [ok, ok], [{ ...ok, base: -1 }], [{ ...ok, base: "0" }], [{ ...ok, value: "text" }], [{ ...ok, value: [1] }], [ok, change("about", { a: "x".repeat(200001) })], Array.from({ length: 201 }, (_, i) => change(`tasks:t${i}`, {}))]) assert.equal((await owner.post("/api/vault/owner", { changes })).status, 400);
  assert.equal((await owner.get("/api/vault/owner")).body.version, 0); for (const since of ["-1", "x", "1.5"]) assert.equal((await owner.get(`/api/vault/owner?since=${since}`)).status, 400);
});

test("a large vault arrives in pages without gaps", async () => {
  const site = await createSite(), owner = await site.owner(), a = device(owner, { path: "/api/vault/owner" }); a.state.notes = Array.from({ length: 1300 }, (_, i) => ({ id: `n${i}`, kind: "note", text: `${i} ${"word ".repeat(400)}`, date: "2027-01-15", pinned: false }));
  assert.equal(await a.sync(), "saved"); assert.equal((await owner.get("/api/vault/owner")).body.more, true); const b = device(owner, { path: "/api/vault/owner" }); await b.sync(); assert.deepEqual(b.state.notes, a.state.notes);
});

test("merging rules", () => {
  assert.deepEqual(merge("tasks:a", null, { a: 1 }, null), { a: 1 }); assert.equal(merge("tasks:a", { a: 1 }, null, { a: 1 }), null); assert.deepEqual(merge("tasks:a", { a: 1 }, { a: 1 }, null), null);
  assert.deepEqual(merge("focus", { active: 1 }, { active: null }, { active: 2 }), { active: 2 }); const s = openState(), p = looks(), again = join(split(s, p)); assert.deepEqual(completeState(again.state), s); assert.deepEqual(again.prefs, p);
});
