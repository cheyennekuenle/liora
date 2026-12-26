import test from "node:test";
import assert from "node:assert/strict";
import * as D from "../design-preview/public/assets/js/dates.js";
import * as M from "../design-preview/public/assets/js/model.js";
import { openState, sampleState } from "../design-preview/public/assets/js/demo.js";

test("days survive month ends, leap years and clock changes", () => {
  assert.equal(D.addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(D.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(D.addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(D.daysBetween("2027-03-27", "2027-03-29"), 2);
  assert.equal(D.isISO("2027-02-30"), false);
});
test("month grids are whole Monday-first weeks covering every day", () => {
  for (let m = 1; m <= 12; m++) {
    const iso = `2027-${String(m).padStart(2, "0")}-15`, grid = D.monthGrid(iso), days = grid.flat();
    assert.ok(grid.every((w) => w.length === 7 && D.fromISO(w[0]).getDay() === 1));
    const inMonth = days.filter((d) => d.slice(0, 7) === iso.slice(0, 7));
    assert.equal(inMonth.length, new Date(2027, m, 0).getDate());
  }
});
test("moon phases match published new and full moons within a day", () => {
  const near = (iso, target) => Math.min(...[0, 1].map((k) => Math.abs(D.moon(iso).phase - target - k), 1)) * 29.53;
  for (const iso of ["2024-01-11", "2025-01-29", "2026-08-12"]) assert.ok(near(iso, 0) < 1, iso);
  for (const iso of ["2024-01-25", "2025-03-14", "2026-03-03"]) assert.ok(near(iso, .5) < 1, iso);
});
test("each lunation shows four principal phases, never the same one twice running", () => {
  const seen = []; for (let d = "2026-01-01"; d < "2027-01-01"; d = D.addDays(d, 1)) { const p = D.principalPhase(d); if (p) seen.push(p); }
  assert.ok(seen.length >= 48 && seen.length <= 51, String(seen.length));
  assert.ok(seen.every((p, i) => i === 0 || p !== seen[i - 1]));
});
test("a day keeps timed tasks at their hour and spreads the rest", () => {
  const p = M.placeDay([{ id: "a", time: "09:00" }, { id: "b", time: "18:30" }, { id: "c" }, { id: "d" }]);
  assert.equal(p.find((x) => x.id === "a").hour, 9); assert.equal(p.find((x) => x.id === "b").hour, 18.5);
  assert.equal(new Set(p.map((x) => x.hour)).size, 4);
  assert.ok(p.every((x) => x.hour >= M.DAY_START && x.hour <= M.DAY_END));
});
test("goal constellations are stable and stay inside their frame", () => {
  for (let n = 1; n <= 9; n++) { const c = M.constellation("goal", n); assert.equal(c.length, n); assert.deepEqual(c, M.constellation("goal", n)); assert.ok(c.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)); }
});
test("tasks are grouped once each, and unfinished ones carry over", () => {
  const s = sampleState("2027-05-10"), g = M.groupTasks([...s.tasks, { id: "old", title: "Old", date: "2027-05-01", done: false }], "2027-05-10");
  assert.deepEqual(g.overdue.map((t) => t.id), ["old"]);
  assert.equal(Object.values(g).flat().length, s.tasks.length + 1);
});
test("form checks explain what to fix", () => {
  assert.ok(M.validate("task", { title: "  " }).title);
  assert.ok(M.validate("event", { title: "x", date: "2027-01-01", time: "10:00", end: "09:00" }).end);
  assert.ok(M.validate("countdown", { title: "x" }).date);
  assert.ok(M.validate("goal", { title: "x", steps: "one" }).steps);
  assert.ok(M.validate("goal", { title: "x", steps: "a\n".repeat(10) }).steps);
  assert.deepEqual(M.validate("goal", { title: "x", steps: "one\ntwo" }), {});
});
test("widget layouts are repaired and reordered safely", () => {
  assert.equal(M.repairWidgets("nonsense").length, M.WIDGETS.length);
  const r = M.repairWidgets([{ id: "goal", size: "wide" }, { id: "goal" }, { id: "gone" }]);
  assert.equal(r.length, M.WIDGETS.length); assert.equal(r[0].id, "goal"); assert.equal(new Set(r.map((w) => w.id)).size, r.length);
  assert.deepEqual(M.moveItem([1, 2, 3], 0, 2), [2, 3, 1]);
});
test("focus runs count back from today or yesterday only", () => {
  const log = ["2027-05-09", "2027-05-08", "2027-05-06"].map((date) => ({ date }));
  assert.equal(M.focusRun(log, "2027-05-10"), 2); assert.equal(M.focusRun(log, "2027-05-12"), 0);
  assert.equal(M.clock(1500), "25:00"); assert.equal(M.clock(-3), "00:00");
});
test("sample and open states share one shape", () => assert.deepEqual(Object.keys(sampleState()).sort(), Object.keys(openState()).sort()));
