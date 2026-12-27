// The focus clock. It stores when a session ends rather than counting ticks, so a sleeping
// tab, a reload or a slow frame never loses time. A session with a `plan` is a Pomodoro
// cycle: the same clock, moving from focus to rest and back.
import { state, update } from "./store.js";
import { newId } from "./model.js";
import { toISO, today } from "./dates.js";
import { following, roll } from "./time.js";

const watchers = new Set(); let beat = null, onDone = () => {}, onTurn = () => {};
export const watch = (fn) => { watchers.add(fn); return () => watchers.delete(fn); };
export const whenDone = (fn) => { onDone = fn; };
/** Called when a Pomodoro moves on: the part that ended, and the one now showing (or null). */
export const whenTurned = (fn) => { onTurn = fn; };
export function remaining(a = state.focus.active, now = Date.now()) { return !a ? 0 : a.pausedWith ?? Math.max(0, (a.endsAt - now) / 1000); }
export const share = (a = state.focus.active) => (a ? 1 - remaining(a) / (a.minutes * 60) : 0);
export function start(minutes, title) { update((x) => { x.focus.active = { minutes, title, endsAt: Date.now() + minutes * 6e4, pausedWith: null }; }); run(); }
export function startCycle(plan, title) { update((x) => { x.focus.active = { minutes: plan.work, title, endsAt: Date.now() + plan.work * 6e4, pausedWith: null, plan: { ...plan }, phase: "work", round: 1 }; }); run(); }
export const pause = () => update((x) => { const a = x.focus.active; if (a && a.pausedWith === null) a.pausedWith = remaining(a); });
export const resume = () => { update((x) => { const a = x.focus.active; if (a) { a.endsAt = Date.now() + a.pausedWith * 1000; a.pausedWith = null; } }); run(); };
/** Back to the full length of this session or part, waiting to begin. */
export const reset = () => update((x) => { const a = x.focus.active; if (a) a.pausedWith = a.minutes * 60; });
/** Whether the clock is full and waiting, after a reset or before the next part. */
export const waiting = (a = state.focus.active) => !!a && a.pausedWith !== null && a.pausedWith >= a.minutes * 60;
const resting = (a) => !!a.plan && a.phase !== "work";
/** Whole minutes spent so far. Rests are never counted as focus. */
const spent = (a) => { const minutes = resting(a) ? 0 : Math.floor((a.minutes * 60 - remaining(a)) / 60); return minutes > 0 ? { id: newId(), date: today(), minutes, title: a.title } : null; };
/** Two devices that both see a session finish log the same entry, so it counts once. */
const logId = (a) => `f${Math.round(a.endsAt).toString(36)}`;
const record = (x, entry) => { if (!x.focus.log.some((l) => l.id === entry.id)) x.focus.log.unshift(entry); };
/** Ending early keeps the whole minutes already spent, if there were any. */
export function end(finished = false) {
  const a = state.focus.active; if (!a) return null;
  const entry = finished ? { id: logId(a), date: today(), minutes: a.minutes, title: a.title } : spent(a);
  update((x) => { if (entry) record(x, entry); x.focus.active = null; });
  return entry;
}
/** Moves a Pomodoro straight to its next part. Minutes already given to focus are kept. */
export function skip() {
  const a = state.focus.active; if (!a?.plan) return null; const entry = spent(a), n = following(a);
  update((x) => { if (entry) x.focus.log.unshift(entry); x.focus.active = n && { ...a, ...n, endsAt: Date.now() + n.minutes * 6e4, pausedWith: null }; }); run();
  return n;
}
export function run() { clearInterval(beat); if (state.focus.active) { beat = setInterval(tick, 250); tick(); } }
function tick() {
  const a = state.focus.active; if (!a) return clearInterval(beat);
  if (remaining(a) <= 0) { if (a.plan) return turn(a); clearInterval(beat); const entry = end(true); onDone(entry); return; }
  watchers.forEach((fn) => fn(a));
}
function turn(a) {
  const { active, ended } = roll(a, Date.now()), kept = ended.filter((p) => p.phase === "work").map((p) => ({ id: logId(p), date: toISO(new Date(p.endsAt)), minutes: p.minutes, title: p.title }));
  update((x) => { for (const entry of kept) record(x, entry); x.focus.active = active; });
  if (!active) clearInterval(beat);
  onTurn(ended.at(-1), active);
}
