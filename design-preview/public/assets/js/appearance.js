// Look and feel controls. Every change applies and saves at once.
import { choices, field, h } from "./dom.js"; import { prefs, setPrefs, state, update } from "./store.js"; import { applyLook, themePicker } from "./themes.js";
export const skyControls = () => themePicker("theme", null, { legend: "Your sky", hidden: true });
export const nameControl = () => field("What Liora calls you", h("input", { class: "input", type: "text", maxlength: 40, autocomplete: "off", value: state.name, data: { fk: "set-name" }, on: { change: (e) => update((x) => { x.name = e.target.value.trim(); }) } }), { hint: state.source === "sample" ? "While this is empty, the sample data calls you Ondine." : null });
export const comfortControls = () => [
  choices("Motion", "motion", [{ id: "auto", label: "Follow my device" }, { id: "gentle", label: "Gentle" }, { id: "still", label: "Still" }], prefs.motion, (m) => { setPrefs({ motion: m }, { quiet: true }); applyLook(); }),
  choices("Text size", "text", [{ id: "standard", label: "Standard" }, { id: "large", label: "Large" }], prefs.text, (t) => { setPrefs({ text: t }, { quiet: true }); applyLook(); }),
  toggle("Celebrations", "A moment of light when a day, goal or session completes", prefs.celebrate, (on) => setPrefs({ celebrate: on }, { quiet: true }))
];
export const toggle = (label, hint, checked, onchange, fk) => h("label", { class: "switch" }, h("span", {}, h("span", { class: "label" }, label), hint && h("span", { class: "hint", style: { display: "block" } }, hint)), h("input", { type: "checkbox", role: "switch", checked, data: { fk }, on: { change: (e) => onchange(e.target.checked) } }));
