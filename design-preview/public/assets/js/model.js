// Liora's rules: how a day becomes a constellation, how things are sorted and checked. Pure, no DOM.
import { addDays, daysBetween, hourOf, isISO } from "./dates.js";
import { repairWatch } from "./time.js";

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
export const upcomingCountdowns = (list, now) => list.filter((c) => c.date >= now).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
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
  if (!title) errors.title = { note: "Write something down first.", idea: "Write something down first.", ritual: "Name the ritual first.", task: "Name the task first.", event: "Name the event first.", countdown: "Name the day you are counting towards.", goal: "Name the goal first." }[type];
  else if (title.length > 120 && type !== "note" && type !== "idea") errors.title = "Keep the name under 120 characters.";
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

/* My Universe */
export const SECTIONS = [
  { id: "timers", name: "Counting Down" },
  { id: "orbit", name: "Today's Orbit" }, { id: "constellation", name: "Your Constellation" }, { id: "calendar", name: "Celestial Calendar" }, { id: "moments", name: "Moments That Matter" },
  { id: "rituals", name: "Daily Rituals" }, { id: "sanctuary", name: "The Sanctuary" }, { id: "focus", name: "Focus Space" }, { id: "journey", name: "Your Journey" }
];
export const RITUAL_TIMES = [{ id: "dawn", label: "Morning" }, { id: "day", label: "Afternoon" }, { id: "dusk", label: "Evening" }];
/** Sessions saved before rituals, notes and the stopwatch existed gain empty ones instead of being thrown away. */
export function completeState(s) { for (const k of ["rituals", "notes"]) if (!Array.isArray(s[k])) s[k] = []; s.stopwatch = repairWatch(s.stopwatch); return s; }

/** A point on the day's circle. Midnight is at the foot, 06:00 on the left, noon at the crown. */
export function onOrbit(hour, r) { const a = (hour / 24) * Math.PI * 2; return { x: -r * Math.sin(a), y: r * Math.cos(a) }; }
export const RINGS = { priority: 142, task: 206, event: 268 };
/** Hours on one ring, eased apart until neighbours are at least `gap` apart around the circle. */
export function spread(hours, gap) {
  const order = hours.map((h, i) => ({ h, i })).sort((a, b) => a.h - b.h), n = order.length, room = Math.min(gap, 24 / Math.max(1, n));
  const first = order[0]?.h; if (n * gap > 20) order.forEach((o, k) => { o.h = first + k * 24 / n; }); // a full ring is shared evenly
  else if (n > 1) for (let pass = 0; pass < 600; pass++) {
    let moved = false;
    for (let k = 0; k < n; k++) { const a = order[k], b = order[(k + 1) % n], d = b.h - a.h + (k === n - 1 ? 24 : 0); if (d < room - 1e-4) { const push = (room - d) / 2 + 1e-5; a.h -= push; b.h += push; moved = true; } }
    if (!moved) break;
  }
  const out = []; for (const { h, i } of order) out[i] = (h + 24) % 24; return out;
}
/** Everything circling today: priorities nearest, then tasks, then appointments. */
export function orbitBodies(state, now) {
  const tasks = tasksForToday(state.tasks, now), hours = new Map(placeDay(tasks).map((p) => [p.id, p.hour]));
  const all = [...tasks.map((t) => ({ id: t.id, kind: t.north ? "priority" : "task", title: t.title, time: t.time, done: t.done, hour: t.time ? hourOf(t.time) : hours.get(t.id) })),
    ...state.events.filter((e) => e.date === now).map((e) => ({ id: e.id, kind: "event", title: e.title, time: e.time, end: e.end, place: e.place, done: false, hour: e.time ? hourOf(e.time) : 12 }))];
  for (const kind of Object.keys(RINGS)) { const mine = all.filter((b) => b.kind === kind), eased = spread(mine.map((b) => b.hour), 24 * 46 / (2 * Math.PI * RINGS[kind])); mine.forEach((b, i) => Object.assign(b, onOrbit(eased[i], RINGS[kind]), { at: eased[i] })); }
  return all.sort((a, b) => a.hour - b.hour);
}
/** The next thing asked of today: something still ahead, otherwise the first thing left unlit. */
export function nextBody(bodies, hour) { return bodies.find((b) => !b.done && b.time && b.hour >= hour) || bodies.find((b) => !b.done && b.kind !== "event") || null; }

export const lastDays = (now, n) => Array.from({ length: n }, (_, i) => addDays(now, i - n + 1));
export const keptIn = (ritual, days) => days.filter((d) => ritual.kept.includes(d)).length;
export function milestones(goals) { return goals.flatMap((g) => g.steps.filter((x) => x.done && x.doneOn).map((x) => ({ id: `${g.id}-${x.id}`, title: x.title, goal: g.title, date: x.doneOn }))).sort((a, b) => a.date.localeCompare(b.date)); }
/** What the last `n` days hold, counted from what is actually in this tab. */
export function journey(state, now, n = 30) {
  const from = addDays(now, 1 - n), within = (d) => !!d && d >= from && d <= now;
  return { stars: milestones(state.goals).filter((m) => within(m.date)).length, tasks: state.tasks.filter((t) => t.done && within(t.doneOn)).length, minutes: state.focus.log.filter((l) => within(l.date)).reduce((a, l) => a + l.minutes, 0),
    rituals: state.rituals.reduce((a, r) => a + r.kept.filter(within).length, 0), pages: state.journal.filter((j) => within(j.date) && j.text.trim()).length };
}
export const duration = (minutes) => { const h = Math.floor(minutes / 60), m = minutes % 60; return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`; };
/** Side-by-side lanes for things that overlap on a timeline. */
export function lanes(items) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end), out = []; let group = [], until = -1;
  const settle = () => { const of = Math.max(0, ...group.map((g) => g.lane)) + 1; for (const g of group) out.push({ ...g, of }); group = []; };
  for (const it of sorted) { if (it.start >= until) { settle(); until = -1; } let lane = 0; while (group.some((g) => g.lane === lane && g.end > it.start)) lane++; group.push({ ...it, lane }); until = Math.max(until, it.end); }
  settle(); return out;
}
