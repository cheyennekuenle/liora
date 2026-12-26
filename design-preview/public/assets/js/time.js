// Timekeeping rules for countdowns, Pomodoro cycles and the stopwatch. Pure, no DOM.
// Everything is worked out from saved moments, never from counted ticks, so a refresh,
// a sleeping tab or a clock change cannot make a timer drift.
import { addMonths, daysBetween, toISO } from "./dates.js";

export const OCCASIONS = [
  { id: "birthday", label: "Birthday" }, { id: "holiday", label: "Holiday" }, { id: "deadline", label: "Deadline" },
  { id: "appointment", label: "Appointment" }, { id: "release", label: "Book release" }, { id: "milestone", label: "Milestone" }
];
export const STYLES = [{ id: "moon", label: "Moon" }, { id: "eclipse", label: "Eclipse" }, { id: "orbit", label: "Orbit" }, { id: "constellation", label: "Constellation" }];
export const TINTS = [{ id: "own", label: "The sky's own" }, { id: "champagne", label: "Champagne" }, { id: "rose", label: "Rose" }, { id: "lilac", label: "Lilac" }, { id: "tide", label: "Tide" }, { id: "moonstone", label: "Moonstone" }, { id: "ember", label: "Ember" }];
const known = (list, id, fallback) => (list.some((x) => x.id === id) ? id : fallback);
export const styleOf = (id, fallback = "moon") => known(STYLES, id, fallback);
export const tintOf = (id) => known(TINTS, id, "own");
export const occasionName = (c) => OCCASIONS.find((x) => x.id === c.occasion)?.label || "";

/* Countdowns */
const at = (iso, time) => { const [y, m, d] = iso.split("-").map(Number), [h, min] = (time || "00:00").split(":").map(Number); return new Date(y, m - 1, d, h, min).getTime(); };
export const targetOf = (c) => at(c.date, c.time);
/** Whole local days, then hours, minutes and seconds. A day is a calendar day even when the clocks change. */
export function countdownParts(c, now = Date.now()) {
  const n = new Date(now), target = targetOf(c), calendar = daysBetween(toISO(n), c.date), timed = !!c.time;
  const later = (k) => new Date(n.getFullYear(), n.getMonth(), n.getDate() + k, n.getHours(), n.getMinutes(), n.getSeconds(), n.getMilliseconds()).getTime();
  if (now >= target) return { arrived: true, timed, calendar, days: 0, h: 0, m: 0, s: 0 };
  let days = calendar; if (later(days) > target) days--;
  const s = Math.floor((target - later(days)) / 1000);
  return { arrived: false, timed, calendar, days, h: Math.floor(s / 3600), m: Math.floor(s / 60) % 60, s: s % 60 };
}
const two = (n) => String(n).padStart(2, "0");
export const hms = (p) => `${two(p.h)}:${two(p.m)}:${two(p.s)}`;
/** Countdowns whose moment passed between two looks at the clock. */
export const arrivals = (list, before, now) => list.filter((c) => { const t = targetOf(c); return t > before && t <= now; });
/** The same day in the first year still ahead. 29 February keeps to the end of February. */
export function nextYear(c, today) { let n = 1; while (addMonths(c.date, 12 * n) <= today) n++; return addMonths(c.date, 12 * n); }
/** Countdowns chosen for My Universe. Until one is chosen, the nearest day stands in. */
export function chosen(upcoming) { const picked = upcoming.filter((c) => c.pinned); return { list: picked.length ? picked : upcoming.slice(0, 1), picked: picked.length > 0 }; }

/* Pomodoro */
export const POMODORO = { work: 25, rest: 5, long: 15, rounds: 4, flow: true };
export const LIMITS = { work: [1, 180], rest: [1, 60], long: [1, 90], rounds: [1, 12] };
export function checkPlan(p) {
  const errors = {};
  for (const [k, [min, max]] of Object.entries(LIMITS)) { const n = Number(p[k]); if (String(p[k]).trim() === "" || !Number.isInteger(n) || n < min || n > max) errors[k] = `Choose a whole number from ${min} to ${max}.`; }
  return errors;
}
export const repairPlan = (p) => ({ ...POMODORO, ...Object.fromEntries(Object.keys(LIMITS).filter((k) => p && !checkPlan({ ...POMODORO, [k]: p[k] })[k]).map((k) => [k, Number(p[k])])), flow: p?.flow !== false });
/** The part that follows this one, or null once the long rest is over. */
export function following({ plan, phase, round }) {
  if (phase === "work") return round < plan.rounds ? { phase: "rest", round, minutes: plan.rest } : { phase: "long", round, minutes: plan.long };
  return phase === "rest" ? { phase: "work", round: round + 1, minutes: plan.work } : null;
}
/** Moves a cycle past every part that has ended, however long ago the tab last looked. */
export function roll(active, now) {
  let a = active; const ended = [];
  while (a && a.pausedWith === null && a.endsAt <= now) {
    ended.push(a); const n = following(a);
    a = n && { ...a, ...n, endsAt: a.endsAt + n.minutes * 6e4, pausedWith: a.plan.flow ? null : n.minutes * 60 };
  }
  return { active: a, ended };
}
export const partName = (a) => (!a?.plan ? "Focus" : a.phase === "work" ? "Focus" : a.phase === "rest" ? "Short rest" : "Long rest");

/* Stopwatch */
export const freshWatch = () => ({ startedAt: null, held: 0, laps: [], title: "" });
export function repairWatch(w) {
  const ok = w && typeof w === "object" && (w.startedAt === null || Number.isFinite(w.startedAt)) && Number.isFinite(w.held) && w.held >= 0;
  return ok ? { startedAt: w.startedAt, held: w.held, laps: Array.isArray(w.laps) ? w.laps.filter(Number.isFinite) : [], title: typeof w.title === "string" ? w.title : "" } : freshWatch();
}
export const elapsed = (w, now = Date.now()) => w.held + (w.startedAt === null ? 0 : Math.max(0, now - w.startedAt));
export function stopclock(ms, tenths = false) {
  const t = Math.floor(ms / 100), s = Math.floor(t / 10), h = Math.floor(s / 3600), base = `${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  return (h ? `${h}:${base}` : base) + (tenths ? `.${t % 10}` : "");
}
