// The focus clock. It stores when a session ends rather than counting ticks, so a sleeping
// tab, a reload or a slow frame never loses time.
import { state, update } from "./store.js";
import { newId } from "./model.js";
import { today } from "./dates.js";

const watchers = new Set(); let beat = null, onDone = () => {};
export const watch = (fn) => { watchers.add(fn); return () => watchers.delete(fn); };
export const whenDone = (fn) => { onDone = fn; };
export function remaining(a = state.focus.active, now = Date.now()) { return !a ? 0 : a.pausedWith ?? Math.max(0, (a.endsAt - now) / 1000); }
export const share = (a = state.focus.active) => (a ? 1 - remaining(a) / (a.minutes * 60) : 0);
export function start(minutes, title) { update((x) => { x.focus.active = { minutes, title, endsAt: Date.now() + minutes * 6e4, pausedWith: null }; }); run(); }
export const pause = () => update((x) => { const a = x.focus.active; if (a && a.pausedWith === null) a.pausedWith = remaining(a); });
export const resume = () => { update((x) => { const a = x.focus.active; if (a) { a.endsAt = Date.now() + a.pausedWith * 1000; a.pausedWith = null; } }); run(); };
/** Ending early keeps the whole minutes already spent, if there were any. */
export function end(finished = false) {
  const a = state.focus.active; if (!a) return null;
  const minutes = finished ? a.minutes : Math.floor((a.minutes * 60 - remaining(a)) / 60), entry = minutes > 0 ? { id: newId(), date: today(), minutes, title: a.title } : null;
  update((x) => { if (entry) x.focus.log.unshift(entry); x.focus.active = null; });
  return entry;
}
export function run() { clearInterval(beat); if (state.focus.active) { beat = setInterval(tick, 250); tick(); } }
function tick() {
  const a = state.focus.active; if (!a) return clearInterval(beat);
  if (remaining(a) <= 0) { clearInterval(beat); const entry = end(true); onDone(entry); return; }
  watchers.forEach((fn) => fn(a));
}
