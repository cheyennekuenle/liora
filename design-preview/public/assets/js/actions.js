// Everything a person can do, with the notice, undo and celebration that follow.
import { notice } from "./dom.js"; import { state, update } from "./store.js";
import { progress, tasksForToday } from "./model.js"; import { today } from "./dates.js"; import { celebrate } from "./celebrate.js";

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
const LISTS = { task: "tasks", event: "events", countdown: "countdowns", goal: "goals", page: "journal" };
export function remove(kind, id) {
  const at = state[LISTS[kind]].findIndex((x) => x.id === id), item = state[LISTS[kind]][at]; if (!item) return;
  update((x) => { x[LISTS[kind]] = x[LISTS[kind]].filter((y) => y.id !== id); });
  notice(`Removed ${item.title ? `“${item.title}”` : "the page"}.`, { action: { label: "Undo", run: () => update((x) => { x[LISTS[kind]].splice(at, 0, item); }) } });
}
export function save(kind, item) {
  update((x) => { const list = x[LISTS[kind]], i = list.findIndex((y) => y.id === item.id); if (i > -1) list[i] = item; else list.push(item); });
}
