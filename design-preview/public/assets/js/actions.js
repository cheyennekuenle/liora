// Everything a person can do, with the notice, undo and celebration that follow.
import { notice } from "./dom.js"; import { state, update } from "./store.js";
import { newId, progress, tasksForToday } from "./model.js"; import { fullDate, today } from "./dates.js"; import { nextYear } from "./time.js"; import { celebrate } from "./celebrate.js";

/** The item that has just been lit, so only its star animates on the next draw. */
export const fresh = { id: null, take() { const id = this.id; this.id = null; return id; } };
export const nav = { go() {} };

export function toggleTask(id) {
  const now = today(), t = state.tasks.find((x) => x.id === id); if (!t) return;
  const lit = !t.done; fresh.id = lit ? id : null;
  update((x) => { const k = x.tasks.find((y) => y.id === id); k.done = lit; k.doneOn = lit ? now : null; });
  const mine = tasksForToday(state.tasks, now);
  if (lit && mine.length > 1 && mine.some((x) => x.id === id) && mine.every((x) => x.done)) celebrate({ title: "Your day is aligned.", text: `All ${mine.length} stars are lit.`, id: now, steps: mine, action: { label: "See a share card", run: () => nav.go("share?card=planner") } });
  else if (lit) notice(`Lit: ${t.title}`, { action: { label: "Undo", run: () => toggleTask(id) } });
}
export function toggleStep(goalId, stepId) {
  const now = today(), before = state.goals.find((g) => g.id === goalId); if (!before) return;
  const step = before.steps.find((x) => x.id === stepId), lit = !step.done; fresh.id = lit ? stepId : null;
  update((x) => { const k = x.goals.find((g) => g.id === goalId).steps.find((y) => y.id === stepId); k.done = lit; k.doneOn = lit ? now : null; });
  const g = state.goals.find((x) => x.id === goalId), p = progress(g);
  if (lit && p.complete) celebrate({ title: "A constellation, complete.", text: g.title, id: g.id, steps: g.steps, action: { label: "See a share card", run: () => nav.go("share?card=achievement") } });
  else if (lit) notice(`Lit: ${step.title}. ${p.done} of ${p.total} stars.`);
}
const LISTS = { task: "tasks", event: "events", countdown: "countdowns", goal: "goals", page: "journal", ritual: "rituals", note: "notes", idea: "notes" };
export function remove(kind, id) {
  const at = state[LISTS[kind]].findIndex((x) => x.id === id), item = state[LISTS[kind]][at]; if (!item) return;
  update((x) => { x[LISTS[kind]] = x[LISTS[kind]].filter((y) => y.id !== id); });
  const name = item.title || (kind === "page" ? "" : clip(item.text || "", 40)); notice(`Removed ${name ? `“${name}”` : "the page"}.`, { action: { label: "Undo", run: () => update((x) => { x[LISTS[kind]].splice(at, 0, item); }) } });
}
export function save(kind, item) {
  update((x) => { const list = x[LISTS[kind]], i = list.findIndex((y) => y.id === item.id); if (i > -1) list[i] = item; else list.push(item); });
}

export const clip = (text, n) => { const line = text.trim().replace(/\s+/g, " "); return line.length > n ? `${line.slice(0, n - 1).trimEnd()}…` : line; };
/** Marks a ritual kept, or not, on a given day. */
export function toggleRitual(id, day = today()) {
  const r = state.rituals.find((x) => x.id === id); if (!r) return; const kept = !r.kept.includes(day); fresh.id = kept ? id : null;
  update((x) => { const k = x.rituals.find((y) => y.id === id); k.kept = kept ? [...k.kept, day] : k.kept.filter((d) => d !== day); });
  if (kept && day === today() && state.rituals.length > 1 && state.rituals.every((x) => x.kept.includes(day))) notice("Every ritual kept today. Rest easy.");
}
/** Quick Capture: one line of text becomes a task, note, event or idea. */
export function capture(kind, { text, date, time }) {
  const id = newId(), title = text.trim(), now = today();
  if (kind === "task") save("task", { id, title, date: date || now, time: time || "", area: "Home", note: "", north: false, done: false, doneOn: null });
  else if (kind === "event") save("event", { id, title, date, time: time || "", end: "", place: "" });
  else save("note", { id, kind, text: title, date: now, pinned: false });
  const undo = () => update((x) => { const l = LISTS[kind]; x[l] = x[l].filter((y) => y.id !== id); });
  notice(`${{ task: "Task", note: "Note", event: "Event", idea: "Idea" }[kind]} kept: ${clip(title, 48)}`, { action: { label: "Undo", run: undo } });
}
/** Chooses, or stops choosing, a countdown for the top of My Universe. */
export const togglePin = (id) => update((x) => { const c = x.countdowns.find((y) => y.id === id); if (c) c.pinned = !c.pinned; });
/** Turns a day that has passed towards the same day in the next year still ahead. */
export function countAgain(id) {
  const c = state.countdowns.find((x) => x.id === id); if (!c) return; const { date, since } = c, set = (patch) => update((x) => { Object.assign(x.countdowns.find((y) => y.id === id) || {}, patch); });
  set({ date: nextYear(c, today()), since: today() }); notice(`Counting to ${fullDate(c.date)}.`, { action: { label: "Undo", run: () => set({ date, since }) } });
}
