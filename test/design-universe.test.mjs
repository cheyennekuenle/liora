import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import * as M from "../design-preview/public/assets/js/model.js";
import { sampleState } from "../design-preview/public/assets/js/demo.js";
import { addDays } from "../design-preview/public/assets/js/dates.js";

const root = new URL("../design-preview/public/", import.meta.url), NOW = "2027-05-10";
const apart = (a, b) => { const d = Math.abs(a - b) % 24; return Math.min(d, 24 - d); };

test("the orbit reads as a clock: midnight below, six left, noon above", () => {
  const near = (p, x, y) => Math.hypot(p.x - x, p.y - y) < 1e-9;
  assert.ok(near(M.onOrbit(0, 10), 0, 10)); assert.ok(near(M.onOrbit(6, 10), -10, 0)); assert.ok(near(M.onOrbit(12, 10), 0, -10)); assert.ok(near(M.onOrbit(18, 10), 10, 0));
});
test("bodies on one ring never sit on top of each other, even across midnight", () => {
  for (const hours of [[9, 9, 9, 9], [23.8, .1, 0], [12], [], Array.from({ length: 40 }, () => 10)]) {
    const out = M.spread(hours, 1), room = Math.min(1, 24 / Math.max(1, hours.length)); assert.equal(out.length, hours.length);
    out.forEach((a, i) => out.forEach((b, k) => { if (i < k) assert.ok(apart(a, b) > room - .05, `${a} ${b}`); }));
  }
  assert.deepEqual(M.spread([8, 14], 1), [8, 14]);
});
test("everything planned for today circles once, on the right ring", () => {
  const s = sampleState(NOW), b = M.orbitBodies(s, NOW); assert.equal(new Set(b.map((x) => x.id)).size, b.length);
  assert.equal(b.length, M.tasksForToday(s.tasks, NOW).length + s.events.filter((e) => e.date === NOW).length);
  for (const x of b) assert.ok(Math.abs(Math.hypot(x.x, x.y) - M.RINGS[x.kind]) < 1e-6);
  assert.equal(M.nextBody(b, 9).id, "t-letter"); assert.equal(M.nextBody(b.map((x) => ({ ...x, done: true })), 9), null);
});
test("overlapping plans share the width of the planner", () => {
  const out = M.lanes([{ start: 9, end: 11 }, { start: 10, end: 12 }, { start: 13, end: 14 }]); assert.deepEqual(out.map((x) => [x.lane, x.of]), [[0, 2], [1, 2], [0, 1]]);
});
test("the journey counts only what is there, and only in its window", () => {
  const s = sampleState(NOW), j = M.journey(s, NOW, 30); assert.equal(j.minutes, s.focus.log.reduce((a, l) => a + l.minutes, 0)); assert.equal(j.pages, 3);
  s.focus.log.push({ id: "old", date: addDays(NOW, -30), minutes: 999, title: "" }); assert.equal(M.journey(s, NOW, 30).minutes, j.minutes);
  assert.equal(M.duration(125), "2 h 5 min"); assert.equal(M.duration(60), "1 h"); assert.equal(M.duration(0), "0 min");
});
test("sessions saved before rituals and notes are completed, not discarded", () => {
  const old = sampleState(NOW); delete old.rituals; delete old.notes; const s = M.completeState(old); assert.deepEqual([s.rituals, s.notes], [[], []]); assert.ok(s.tasks.length);
});
test("capture explains what is missing", () => { for (const k of ["task", "note", "event", "idea", "ritual"]) assert.ok(M.validate(k, { title: " " }).title, k); assert.ok(M.validate("event", { title: "x", date: "" }).date); assert.deepEqual(M.validate("note", { title: "x".repeat(300) }), {}); });
test("both doors load the same sanctuary", async () => {
  const strip = (t) => t.replace(/<title>.*?<\/title>/, "").replace(/<meta name="description".*?>/, "").replace(/<body[^>]*>/, ""); const [a, b] = await Promise.all(["app/index.html", "universe/index.html"].map((f) => readFile(new URL(f, root), "utf8"))); assert.equal(strip(a), strip(b));
});
test("every sky has its cloudscape", async () => { const css = await readFile(new URL("assets/css/themes.css", root), "utf8"), files = [...css.matchAll(/url\("\/(assets\/sky\/[^"]+)"\)/g)].map((m) => m[1]); assert.equal(files.length, 24); for (const f of files) assert.ok((await stat(new URL(f, root))).size > 1000, f); });
