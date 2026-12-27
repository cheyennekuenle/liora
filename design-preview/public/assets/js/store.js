// State for Liora on this device. What you write lives in sessionStorage and is gone when the
// tab closes; only look-and-feel choices use localStorage. Nothing here is sent anywhere:
// in an account, members/public/start.js listens through `onSave` and does the saving.
import { openState, sampleState } from "./demo.js";
import { completeState, defaultWidgets, repairWidgets, SECTIONS } from "./model.js";
import { POMODORO, repairPlan, styleOf, tintOf } from "./time.js";

const DATA = "liora.preview.day", PREFS = "liora.preview.look";
const defaults = () => ({ theme: "elysian", motion: "auto", celebrate: true, text: "standard", welcomed: false, daySky: "elysian", nightSky: "midnight", rail: null, hidden: [], widgets: defaultWidgets(), pomodoro: { ...POMODORO }, focusLook: { style: "eclipse", tint: "own" }, watchLook: { style: "orbit", tint: "own" } });
export const trouble = { storage: false, restored: false };

const read = (area, key) => {
  let raw = null;
  try { raw = window[area].getItem(key); } catch { trouble.storage = true; return null; }
  if (raw === null) return null;
  try { return JSON.parse(raw); } catch { trouble.restored = true; return null; }
};
const write = (area, key, value) => {
  try { window[area].setItem(key, JSON.stringify(value)); return true; } catch { trouble.storage = true; return false; }
};
const sound = (s) => s && s.v === 1 && ["tasks", "events", "countdowns", "goals", "journal"].every((k) => Array.isArray(s[k])) && s.focus && Array.isArray(s.focus.log);

const storedPrefs = read("localStorage", PREFS), storedData = read("sessionStorage", DATA);
export const prefs = { ...defaults(), ...(storedPrefs && typeof storedPrefs === "object" ? storedPrefs : {}) };
prefs.widgets = repairWidgets(prefs.widgets);
prefs.pomodoro = repairPlan(prefs.pomodoro);
for (const [k, style] of [["focusLook", "eclipse"], ["watchLook", "orbit"]]) prefs[k] = { style: styleOf(prefs[k]?.style, style), tint: tintOf(prefs[k]?.tint) };
prefs.hidden = Array.isArray(prefs.hidden) ? prefs.hidden.filter((id) => SECTIONS.some((x) => x.id === id)) : [];
if (storedData && !sound(storedData)) trouble.restored = true;
export let state = sound(storedData) ? completeState(storedData) : sampleState();

const listeners = new Set();
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const savers = new Set();
/** Called after every change, including the quiet ones made while typing. */
export const onSave = (fn) => { savers.add(fn); return () => savers.delete(fn); };
const kept = () => savers.forEach((fn) => fn());
const emit = (what) => listeners.forEach((fn) => fn(what));

/** `quiet` saves without redrawing, for text being typed. */
export function update(change, { quiet = false } = {}) { change(state); write("sessionStorage", DATA, state); if (!quiet) emit("state"); kept(); }
export function setPrefs(patch, { quiet = false } = {}) { Object.assign(prefs, patch); write("localStorage", PREFS, prefs); if (!quiet) emit("prefs"); kept(); }
export function begin(kind) { const name = state.name; state = kind === "open" ? openState() : sampleState(); state.name = name; write("sessionStorage", DATA, state); emit("state"); kept(); }
