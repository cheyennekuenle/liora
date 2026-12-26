import { button, choices, h, notice, openDialog } from "./dom.js"; import { begin, prefs, setPrefs, state, update } from "./store.js"; import { applyLook, themePicker } from "./themes.js"; import { field } from "./dom.js"; import { defaultWidgets } from "./model.js";
export function openAppearance() {
  openDialog("Your sanctuary", (close) => h("div", { class: "stack", style: { "--space": "1.7rem" } },
    themePicker("theme", null, { legend: "Sky" }),
    field("What Liora calls you", h("input", { class: "input", type: "text", maxlength: 40, autocomplete: "off", value: state.name, on: { change: (e) => update((x) => { x.name = e.target.value.trim(); }) } })),
    choices("Motion", "motion", [{ id: "auto", label: "Follow my device" }, { id: "gentle", label: "Gentle" }, { id: "still", label: "Still" }], prefs.motion, (m) => { setPrefs({ motion: m }, { quiet: true }); applyLook(); }),
    choices("Text size", "text", [{ id: "standard", label: "Standard" }, { id: "large", label: "Large" }], prefs.text, (t) => { setPrefs({ text: t }, { quiet: true }); applyLook(); }),
    h("label", { class: "switch" }, h("span", {}, h("span", { class: "label" }, "Celebrations"), h("span", { class: "hint", style: { display: "block" } }, "A moment of light when a day, goal or session completes")), h("input", { type: "checkbox", role: "switch", checked: prefs.celebrate, on: { change: (e) => setPrefs({ celebrate: e.target.checked }, { quiet: true }) } })),
    h("section", { class: "stack about", style: { "--space": ".7rem" } }, h("h3", {}, "About this preview"), h("p", { class: "quiet small" }, "Everything here is a design preview with fictional sample data. What you add stays in this tab and disappears when you close it. Nothing is sent to a server."),
      h("div", { class: "row" }, button("Restore the sample day", "line", () => { begin("sample"); close(); notice("The sample day is back."); }), button("Start with an open sky", "line", () => { begin("open"); close(); notice("Your sky is open."); }), button("Reset widgets", "line", () => { setPrefs({ widgets: defaultWidgets() }); notice("Widgets are back where they began."); }), h("a", { class: "btn line", href: "#/welcome", on: { click: close } }, "See the welcome again"))),
    h("p", {}, h("a", { href: "/pricing/" }, "See the planned memberships")), h("footer", {}, button("Done", "gold", close))), { wide: true });
}
