import { h, still } from "./dom.js"; import { prefs, setPrefs } from "./store.js";
export const THEMES = [
  { id: "elysian", name: "Elysian", line: "Ivory cloud, lavender air, champagne light" }, { id: "midnight", name: "Midnight Reverie", line: "Violet hours under a patient moon" },
  { id: "rosewater", name: "Rosewater", line: "Petal dusk with a rose-gold horizon" }, { id: "grove", name: "Enchanted Grove", line: "Deep green quiet and old gold" },
  { id: "pearl", name: "Moonlit Pearl", line: "Moonstone, silver and clear air" }, { id: "crimson", name: "Crimson Eclipse", line: "Ember light behind a dark moon" }
];
const DARK = ["midnight", "grove", "crimson"];
export const isDark = (id = prefs.theme) => DARK.includes(id);
/** Runs a change of sky as one slow dissolve where the browser can, or at once where it cannot. */
export function dissolve(change) { if (still() || !document.startViewTransition) return change(); document.startViewTransition(change).finished.catch(() => {}); }
/** Day to night and back. Returns to whichever light or dark sky was chosen last. */
export function flipSky() { const dark = isDark(), to = dark ? prefs.daySky : prefs.nightSky; dissolve(() => setPrefs({ theme: to, [dark ? "nightSky" : "daySky"]: prefs.theme })); return to; }
export const themeName = (id) => THEMES.find((t) => t.id === id)?.name;
export function applyLook() {
  const root = document.documentElement; root.dataset.theme = prefs.theme; root.dataset.text = prefs.text;
  root.dataset.motion = prefs.motion === "still" || (prefs.motion !== "gentle" && matchMedia("(prefers-reduced-motion: reduce)").matches) ? "still" : "gentle";
}
matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", applyLook);
/** Six arched windows. Real radios underneath, so arrow keys move between skies. */
export function themePicker(name = "theme", onpick, { value = prefs.theme, legend = "Choose your sky", hidden = false } = {}) {
  return h("fieldset", { class: "sky-picker" }, h("legend", { class: hidden ? "sr" : "label" }, legend), h("div", { class: "sky-options" }, THEMES.map((t) =>
    h("label", { class: "sky-option" }, h("input", { type: "radio", name, value: t.id, checked: t.id === value, data: { fk: `${name}-${t.id}` }, on: { change: () => (onpick ? onpick(t.id) : (setPrefs({ theme: t.id }), applyLook())) } }),
      h("span", { class: "arch", "data-theme": t.id, "aria-hidden": "true" }), h("span", { class: "sky-name" }, t.name), h("span", { class: "hint" }, t.line)))));
}
