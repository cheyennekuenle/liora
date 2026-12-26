// How a timer looks: its celestial form and its colour. Shared by countdowns, focus and the stopwatch.
import { choices, h } from "./dom.js"; import { celestial } from "./celestial.js"; import { prefs, setPrefs } from "./store.js"; import { STYLES, styleOf, tintOf, TINTS } from "./time.js";
/** Marks an element with its colour. A colour needs its sky beside it, to choose the light or dark shade. */
export const wearing = (tint, sky = prefs.theme) => (tintOf(tint) === "own" ? {} : { "data-tint": tint, "data-theme": sky });
const sample = (id) => { const c = celestial(id, { small: true }); c.set(.62); return c.svg; };
export function lookPicker(name, look, onchange) {
  const swatch = (id) => h("i", { class: "swatch", "aria-hidden": "true", ...wearing(id) });
  return [choices("Celestial style", `${name}-style`, STYLES.map((x) => ({ ...x, icon: sample(x.id) })), styleOf(look.style), (style) => onchange({ style }), { "data-pick": "style" }),
    choices("Colour", `${name}-tint`, TINTS.map((x) => ({ ...x, icon: swatch(x.id) })), tintOf(look.tint), (tint) => onchange({ tint }), { "data-pick": "tint" })];
}
const open = {};
/** The same choices, folded away beneath a running clock. `key` names the stored preference. */
export const lookDrawer = (key) => h("details", { class: "look-drawer", open: !!open[key], on: { toggle: (e) => { open[key] = e.target.open; } } }, h("summary", {}, "Change its look"),
  h("div", { class: "stack" }, lookPicker(key, prefs[key], (patch) => setPrefs({ [key]: { ...prefs[key], ...patch } }))));
