// Liora's rules: how a day becomes a constellation, how things are sorted and checked. Pure, no DOM.
import { addDays, daysBetween, hourOf, isISO } from "./dates.js";

export const AREAS = ["Home", "Work", "Body", "People", "Craft"];
export const WEATHERS = [
  { id: "luminous", label: "Luminous" }, { id: "clear", label: "Clear" }, { id: "soft", label: "Soft" },
  { id: "misty", label: "Misty" }, { id: "stormy", label: "Stormy" }
];
export const PROMPTS = [
  "What felt lighter today than it did yesterday?",
  "Which small thing would you like to remember in a year?",
  "What are you carrying that you could set down tonight?",
  "Who crossed your mind today, and why?",
  "Where did your attention go when nobody was asking for it?",
  "What would make tomorrow feel well begun?",
  "What did you finish, even quietly?"
];
export const WIDGETS = [
  { id: "tasks", name: "Today's tasks", size: "wide" }, { id: "countdown", name: "Next countdown", size: "small" },
  { id: "agenda", name: "Coming up", size: "small" }, { id: "goal", name: "A goal in view", size: "wide" },
  { id: "focus", name: "Focus", size: "small" }, { id: "journal", name: "Tonight's page", size: "small" },
  { id: "month", name: "Month and moon", size: "small" }, { id: "breath", name: "One slow breath", size: "small" }
];
export const defaultWidgets = () => WIDGETS.map(({ id, size }) => ({ id, size, on: id !== "breath" }));
/** Repairs stored layouts: unknown widgets are dropped, new ones appear hidden at the end. */
export function repairWidgets(list) {
  if (!Array.isArray(list)) return defaultWidgets();
  const seen = new Set();
  const kept = list.filter((w) => w && WIDGETS.some((d) => d.id === w.id) && !seen.has(w.id) && seen.add(w.id))
    .map((w) => ({ id: w.id, size: w.size === "wide" ? "wide" : "small", on: w.on !== false }));
  return [...kept, ...WIDGETS.filter((d) => !seen.has(d.id)).map(({ id, size }) => ({ id, size, on: false }))];
}
export function moveItem(list, from, to) {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function seeded(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
const byTime = (a, b) => (a.time || "99").localeCompare(b.time || "99") || Number(b.north || 0) - Number(a.north || 0) || a.title.localeCompare(b.title);

/** A task belongs to today when it is due, overdue and unfinished, or was finished today. */
export const tasksForToday = (tasks, now) => tasks.filter((t) => (t.done ? t.doneOn === now || t.date === now : t.date && t.date <= now)).sort(byTime);
export function groupTasks(tasks, now) {
  const open = tasks.filter((t) => !t.done), dated = (a, b) => (a.date || "").localeCompare(b.date || "") || byTime(a, b);
  return {
    overdue: open.filter((t) => t.date && t.date < now).sort(dated),
    today: open.filter((t) => t.date === now).sort(byTime),
    upcoming: open.filter((t) => t.date && t.date > now).sort(dated),
    someday: open.filter((t) => !t.date).sort(byTime),
    finished: tasks.filter((t) => t.done).sort((a, b) => (b.doneOn || "").localeCompare(a.doneOn || "") || byTime(a, b))
  };
}
/** Everything that falls on one day, in the order it happens. */
export function itemsOn(state, iso) {
  return [
    ...state.countdowns.filter((c) => c.date === iso).map((c) => ({ kind: "countdown", id: c.id, title: c.title })),
    ...state.events.filter((e) => e.date === iso).map((e) => ({ kind: "event", id: e.id, title: e.title, time: e.time, end: e.end, place: e.place })),
    ...state.tasks.filter((t) => t.date === iso).map((t) => ({ kind: "task", id: t.id, title: t.title, time: t.time, done: t.done }))
  ].sort((a, b) => (a.kind === "countdown" ? "" : a.time || "98").localeCompare(b.kind === "countdown" ? "" : b.time || "98"));
}
export const upcomingCountdowns = (list, now) => list.filter((c) => c.date >= now).sort((a, b) => a.date.localeCompare(b.date));
export const progress = (goal) => { const done = goal.steps.filter((s) => s.done).length; return { done, total: goal.steps.length, complete: goal.steps.length > 0 && done === goal.steps.length }; };

export const DAY_START = 5, DAY_END = 24;
/**
 * Where each task sits on the day arc. Timed tasks keep their hour; untimed
 * ones settle into the widest open stretch, so the sky never bunches up.
 */
export function placeDay(tasks) {
  const clamp = (h) => Math.max(DAY_START + .7, Math.min(DAY_END - .7, h));
  const placed = tasks.filter((t) => t.time).map((t) => ({ id: t.id, hour: clamp(hourOf(t.time)) }));
  for (const t of tasks.filter((x) => !x.time)) {
    const edges = [DAY_START, ...placed.map((p) => p.hour).sort((a, b) => a - b), DAY_END];
    let best = 0;
    for (let i = 1; i < edges.length - 1; i++) if (edges[i + 1] - edges[i] > edges[best + 1] - edges[best] + 1e-9) best = i;
    placed.push({ id: t.id, hour: (edges[best] + edges[best + 1]) / 2 });
  }
  placed.sort((a, b) => a.hour - b.hour);
  return placed.map((p, i) => ({ ...p, lift: (i % 2 ? -1 : 1) * (.45 + seeded(p.id)() * .55) }));
}
/** Star positions for a goal, in a 0..1 box, always the same for the same goal. */
export function constellation(id, count) {
  const rnd = seeded(id), tilt = (rnd() - .5) * .5, bend = rnd() * Math.PI * 2;
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? .5 : i / (count - 1);
    const y = .5 + tilt * (t - .5) + Math.sin(bend + t * 5.2) * .24 + (i % 2 ? .11 : -.11) * (.6 + rnd() * .8);
    return { x: Math.max(.03, Math.min(.97, .06 + t * .88 + (rnd() - .5) * .3 / count)), y: Math.max(.1, Math.min(.9, y)) };
  });
}

/** Field checks shared by every form. Returns { field: message } for anything that needs attention. */
export function validate(type, v) {
  const errors = {}, title = (v.title || "").trim();
  if (!title) errors.title = { task: "Name the task first.", event: "Name the event first.", countdown: "Name the day you are counting towards.", goal: "Name the goal first." }[type];
  else if (title.length > 120) errors.title = "Keep the name under 120 characters.";
  if (v.date && !isISO(v.date)) errors.date = "Choose a date from the calendar.";
  if ((type === "event" || type === "countdown") && !v.date) errors.date = "Choose a date.";
  if (type === "task" && v.time && !v.date) errors.date = "Choose a date to go with the time.";
  if (type === "event" && v.end && !v.time) errors.time = "Add a start time to go with the end time.";
  if (type === "event" && v.time && v.end && v.end <= v.time) errors.end = "The end needs to be later than the start.";
  if (type === "goal") {
    const steps = (v.steps || "").split("\n").map((s) => s.trim()).filter(Boolean);
    if (steps.length < 2) errors.steps = "Add at least two steps, one on each line.";
    else if (steps.length > 9) errors.steps = `A constellation holds up to nine steps. Remove ${steps.length - 9}.`;
  }
  return errors;
}

/** Consecutive days, ending today or yesterday, with at least one finished focus session. */
export function focusRun(log, now) {
  const days = new Set(log.map((l) => l.date));
  let d = days.has(now) ? now : addDays(now, -1), n = 0;
  while (days.has(d)) { n++; d = addDays(d, -1); }
  return n;
}
/** How much of the wait has passed, for a countdown's filling moon. */
export function waitPhase(c, now) {
  const total = Math.max(1, daysBetween(c.since || now, c.date)), left = Math.max(0, daysBetween(now, c.date));
  return Math.max(.04, Math.min(1, 1 - left / total)) * .5;
}
export const clock = (seconds) => { const s = Math.max(0, Math.ceil(seconds)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
export const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
