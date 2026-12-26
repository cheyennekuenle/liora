// The stopwatch. It keeps the moment it was started, so it goes on counting through a refresh.
import { state, update } from "./store.js"; import { elapsed, freshWatch } from "./time.js";
export const reading = () => elapsed(state.stopwatch);
export const running = () => state.stopwatch.startedAt !== null;
export const begun = () => running() || state.stopwatch.held > 0;
export const start = () => update((x) => { if (x.stopwatch.startedAt === null) x.stopwatch.startedAt = Date.now(); });
export const pause = () => update((x) => { const w = x.stopwatch; w.held = elapsed(w); w.startedAt = null; });
export const lap = () => update((x) => { x.stopwatch.laps.push(elapsed(x.stopwatch)); });
/** Returns a way back, so a reset by mistake loses nothing. */
export function reset() { const old = { ...state.stopwatch, held: reading(), startedAt: null }; update((x) => { x.stopwatch = { ...freshWatch(), title: x.stopwatch.title }; }); return () => update((x) => { x.stopwatch = old; }); }
export const rename = (title) => update((x) => { x.stopwatch.title = title; }, { quiet: true });
