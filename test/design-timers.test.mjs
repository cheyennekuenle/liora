import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// A browser-like tab, so the real store and focus clock can be exercised.
const area = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
globalThis.window = { localStorage: area(), sessionStorage: area() };
const T = await import("../design-preview/public/assets/js/time.js"), M = await import("../design-preview/public/assets/js/model.js");
const { openState, sampleState } = await import("../design-preview/public/assets/js/demo.js");
const store = await import("../design-preview/public/assets/js/store.js"), focus = await import("../design-preview/public/assets/js/focus-timer.js"), watch = await import("../design-preview/public/assets/js/stopwatch.js");
const local = (y, m, d, h = 0, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s).getTime();
const saved = () => JSON.parse(window.sessionStorage.getItem("liora.preview.day"));

test("a dated countdown counts calendar days, a timed one counts to the second", () => {
  const now = local(2027, 5, 10, 20, 15, 30);
  assert.equal(T.countdownParts({ date: "2027-05-13" }, now).calendar, 3);
  const p = T.countdownParts({ date: "2027-05-13", time: "19:00" }, now); assert.deepEqual([p.days, T.hms(p)], [2, "22:44:30"]);
  assert.equal(T.countdownParts({ date: "2027-05-10", time: "20:15" }, now).arrived, true);
  assert.equal(T.countdownParts({ date: "2027-05-10", time: "20:16" }, now).s, 30);
});
test("days stay whole across every day of a year, whatever the local clock changes", () => {
  for (let i = 1; i < 366; i++) { const d = new Date(2027, 0, 1 + i), iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, p = T.countdownParts({ date: iso, time: "09:30" }, local(2027, 1, 1, 9)); assert.deepEqual([p.days, p.h, p.m], [i, 0, 30], iso); }
});
test("a countdown arrives once, and can come round again", () => {
  const c = { date: "2027-05-10", time: "12:00" }, t = T.targetOf(c); assert.equal(T.arrivals([c], t - 1000, t).length, 1); assert.equal(T.arrivals([c], t, t + 1000).length, 0);
  assert.equal(T.nextYear({ date: "2024-02-29" }, "2027-01-05"), "2027-02-28"); assert.equal(T.nextYear({ date: "2024-02-29" }, "2027-03-05"), "2028-02-29");
});
test("My Universe shows the chosen countdowns, or the nearest until one is chosen", () => {
  const list = [{ id: "a" }, { id: "b", pinned: true }, { id: "c", pinned: true }];
  assert.deepEqual(T.chosen(list).list.map((c) => c.id), ["b", "c"]); assert.deepEqual(T.chosen([{ id: "a" }, { id: "b" }]).list.map((c) => c.id), ["a"]); assert.deepEqual(T.chosen([]).list, []);
});
test("a Pomodoro cycle runs focus, rest, long rest, and catches up after sleep", () => {
  const plan = { work: 25, rest: 5, long: 15, rounds: 2, flow: true }, t0 = 1e12, a = { plan, phase: "work", round: 1, minutes: 25, title: "x", endsAt: t0 + 25 * 6e4, pausedWith: null };
  assert.equal(T.roll(a, t0).active, a);
  const r = T.roll(a, t0 + 32 * 6e4); assert.deepEqual([r.active.phase, r.active.round, (r.active.endsAt - t0) / 6e4, r.ended.length], ["work", 2, 55, 2]);
  assert.equal(T.roll(a, t0 + 60 * 6e4).active.phase, "long"); const done = T.roll(a, t0 + 71 * 6e4); assert.equal(done.active, null); assert.equal(done.ended.filter((p) => p.phase === "work").length, 2);
  const wait = T.roll({ ...a, plan: { ...plan, flow: false } }, t0 + 500 * 6e4); assert.deepEqual([wait.active.phase, wait.active.pausedWith, wait.ended.length], ["rest", 300, 1]);
});
test("Pomodoro lengths are checked, and damaged choices repaired", () => {
  assert.deepEqual(T.checkPlan(T.POMODORO), {}); assert.deepEqual(Object.keys(T.checkPlan({ work: 0, rest: "", long: 2.5, rounds: 13 })), ["work", "rest", "long", "rounds"]);
  assert.deepEqual(T.repairPlan({ work: 40, rest: "no" }), { ...T.POMODORO, work: 40 }); assert.deepEqual(T.repairPlan(null), T.POMODORO);
});
test("days saved before this phase keep their countdowns, session and log exactly", () => {
  const old = openState(); delete old.stopwatch; old.countdowns = [{ id: "c", title: "Lake", date: "2027-06-01", since: "2027-05-01", sky: "grove", note: "n" }]; old.focus = { active: { minutes: 25, title: "t", endsAt: 5, pausedWith: 90 }, log: [{ id: "l", date: "2027-05-01", minutes: 10, title: "z" }] };
  const before = structuredClone(old), s = M.completeState(old); assert.deepEqual(s.countdowns, before.countdowns); assert.deepEqual(s.focus, before.focus); assert.deepEqual(s.stopwatch, T.freshWatch());
  assert.deepEqual(T.repairWatch({ startedAt: "x" }), T.freshWatch()); assert.ok(M.upcomingCountdowns(sampleState("2027-05-10").countdowns, "2027-05-10").length === 4);
});
test("the original focus session: start, pause, resume, end early", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: local(2027, 5, 10, 9) }); store.begin("open");
  focus.start(25, "Letters"); assert.deepEqual(Object.keys(saved().focus.active), ["minutes", "title", "endsAt", "pausedWith"]);
  t.mock.timers.tick(3 * 6e4); focus.pause(); t.mock.timers.tick(9 * 6e4); assert.equal(focus.remaining(), 22 * 60); focus.resume(); t.mock.timers.tick(6e4); assert.equal(focus.remaining(), 21 * 60);
  assert.equal(focus.end().minutes, 4); assert.equal(saved().focus.active, null); assert.equal(saved().focus.log.length, 1);
  let done = null; focus.whenDone((e) => { done = e; }); focus.start(15, "Whole"); t.mock.timers.tick(15 * 6e4 + 500); assert.equal(done.minutes, 15); assert.equal(saved().focus.log[0].title, "Whole");
});
test("reset refills the clock and waits; a cycle logs focus and never rest", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: local(2027, 5, 10, 9) }); store.begin("open");
  focus.start(25, "x"); t.mock.timers.tick(6e4); focus.reset(); assert.ok(focus.waiting()); assert.equal(focus.remaining(), 1500); focus.resume(); assert.ok(!focus.waiting()); focus.end();
  const turns = []; focus.whenTurned((was, a) => turns.push([was.phase, a?.phase ?? null])); focus.startCycle({ work: 10, rest: 2, long: 4, rounds: 2, flow: true }, "Draft"); for (let i = 0; i < 27; i++) t.mock.timers.tick(6e4);
  assert.deepEqual(turns, [["work", "rest"], ["rest", "work"], ["work", "long"], ["long", null]]); assert.deepEqual(saved().focus.log.map((l) => l.minutes), [10, 10]); assert.equal(saved().focus.active, null);
  focus.startCycle({ work: 10, rest: 2, long: 4, rounds: 2, flow: true }, "Draft"); t.mock.timers.tick(3 * 6e4); assert.equal(focus.skip().phase, "rest"); assert.equal(saved().focus.log[0].minutes, 3); focus.end(); assert.equal(saved().focus.log.length, 3);
});
test("the stopwatch holds while paused, keeps laps, and a reset can be undone", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: local(2027, 5, 10, 9) }); store.begin("open");
  watch.start(); t.mock.timers.tick(61500); watch.lap(); watch.pause(); t.mock.timers.tick(1e6); assert.equal(watch.reading(), 61500); watch.start(); t.mock.timers.tick(500); assert.equal(watch.reading(), 62000);
  assert.equal(saved().stopwatch.laps[0], 61500); const undo = watch.reset(); assert.equal(watch.begun(), false); undo(); assert.equal(watch.reading(), 62000); assert.equal(watch.running(), false);
  assert.equal(T.stopclock(3723400, true), "1:02:03.4"); assert.equal(T.stopclock(65999), "01:05");
});
test("every colour is readable on every sky it can sit on", async () => {
  const dir = new URL("../design-preview/public/assets/css/", import.meta.url), [themes, css] = await Promise.all(["themes.css", "timers.css"].map((f) => readFile(new URL(f, dir), "utf8")));
  const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; }, ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const skies = [...themes.matchAll(/\[data-theme="(\w+)"\]\s*\{([^}]+)\}/g)].map(([, id, body]) => ({ id, dark: body.includes("color-scheme: dark"), ground: body.match(/--ground: (#\w{6})/)[1], panel: body.match(/--panel: (#\w{6})/)[1] })); assert.equal(skies.length, 6);
  for (const { id } of T.TINTS.slice(1)) { const [day, night] = [...css.matchAll(new RegExp(`\\[data-tint="${id}"\\] \\{ --star: (#\\w{6})`, "g"))].map((m) => m[1]); assert.ok(day && night, id); for (const s of skies) for (const k of ["ground", "panel"]) assert.ok(ratio(s.dark ? night : day, s[k]) >= 3, `${id} on ${s.id} ${k}`); }
});
