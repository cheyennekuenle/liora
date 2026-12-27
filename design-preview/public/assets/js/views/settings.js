// Settings: how Liora looks, what My Universe holds, and a plain account of the preview.
import { announce, button, h, notice, openDialog } from "../dom.js"; import { inAccount } from "../place.js"; import { begin, prefs, setPrefs } from "../store.js"; import { defaultWidgets, SECTIONS } from "../model.js"; import { comfortControls, nameControl, skyControls, toggle } from "../appearance.js"; import { aboutPreview } from "../about.js"; import { pageHead } from "./parts.js";
/** In an account, starting again replaces what is saved on every device, so it asks first. */
function startAgain(kind, done) {
  const go = () => { begin(kind); notice(done); };
  if (!inAccount()) return go();
  openDialog("Replace everything?", (close) => h("div", { class: "stack" }, h("p", {}, `Every task, page, note, goal, countdown and session saved to your account is removed on all your devices${kind === "sample" ? ", and a fictional day takes its place" : ""}. This cannot be undone.`),
    h("footer", { class: "row" }, button("Replace everything", "line danger", () => { close(); go(); }), button("Keep what I have", "gold", close))));
}
export function settingsView() {
  const part = (id, title, lead, ...kids) => h("section", { class: "setting", "aria-labelledby": id }, h("div", {}, h("h2", { id }, title), lead && h("p", { class: "quiet" }, lead)), h("div", { class: "stack", style: { "--space": "1.4rem" } }, kids));
  return h("div", { class: "view" }, pageHead("Settings", "Make the light suit you."), h("div", { class: "panel settings" },
    part("st-sky", "Your sky", "Three for day and three for night. The sun and moon button in the navigation moves between your chosen pair.", skyControls()),
    part("st-you", "You", null, nameControl()), part("st-comfort", "Comfort", "Liora follows your device's reduced-motion setting unless you choose otherwise.", comfortControls()),
    part("st-uni", "In My Universe", "Your Morning Sky and Quick Capture are always there. The rest is up to you.", h("div", { class: "section-list" }, SECTIONS.map((x) => toggle(x.name, null, !prefs.hidden.includes(x.id), (on) => { setPrefs({ hidden: on ? prefs.hidden.filter((id) => id !== x.id) : [...prefs.hidden, x.id] }, { quiet: true }); announce(`${x.name} ${on ? "shown" : "hidden"}`); }, `st-${x.id}`))), h("p", { class: "row" }, h("a", { href: "#/today" }, "Open the arrangeable board"), button("Reset the board", "plain", () => { setPrefs({ widgets: defaultWidgets() }); notice("The board is back where it began."); }))),
    part("st-data", inAccount() ? "Your data" : "Preview data", inAccount() ? "Encrypted, saved to your account and shared between your devices." : "What you add stays in this tab and disappears when you close it.", h("div", { class: "row" }, button("Restore the sample day", "line", () => startAgain("sample", "The sample day is back."), { "data-fk": "st-sample" }), button("Start with an open sky", "line", () => startAgain("open", "Your sky is open."), { "data-fk": "st-open" }), h("a", { class: "btn line", href: "#/welcome" }, "See the welcome again"))),
    part("st-about", inAccount() ? "How your data is kept" : "About this preview", inAccount() ? null : "Nothing here is a finished service.", aboutPreview())));
}
