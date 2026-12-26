// Quick Capture: one line, four kinds, always within reach. Text stays in this tab.
import { $, choices, field, h, icon, openDialog } from "./dom.js"; import { capture } from "./actions.js"; import { validate } from "./model.js"; import { today } from "./dates.js";
const KINDS = [{ id: "task", label: "Task", ask: "Something to finish" }, { id: "note", label: "Note", ask: "Something to remember" }, { id: "event", label: "Event", ask: "Somewhere to be" }, { id: "idea", label: "Idea", ask: "A spark, before it drifts" }];
const drafts = {};
export function captureForm(where = "home", { onkept, kind = "task", autofocus = false } = {}) {
  const v = (drafts[where] ??= { kind, text: "", date: "", time: "" }), ask = () => KINDS.find((k) => k.id === v.kind).ask;
  const input = h("input", { class: "input", type: "text", id: `cap-${where}`, maxlength: 400, autocomplete: "off", "aria-label": "What would you like to keep?", placeholder: ask(), value: v.text, autofocus, data: { fk: `cap-${where}` }, on: { input: (e) => { v.text = e.target.value; clear(); peek(); } } });
  const more = h("div", { class: "capture-more" }), problem = h("p", { class: "error", id: `cap-${where}-error`, hidden: true });
  const clear = () => { problem.hidden = true; input.removeAttribute("aria-invalid"); input.removeAttribute("aria-describedby"); };
  const fail = (text, target) => { problem.replaceChildren(icon("alert"), h("span", {}, text)); problem.hidden = false; target.setAttribute("aria-invalid", "true"); target.setAttribute("aria-describedby", problem.id); target.focus(); };
  const extras = () => { const dated = v.kind === "event" || v.kind === "task"; more.replaceChildren(...(dated ? [
    field("Day", h("input", { class: "input", type: "date", name: "date", value: v.date || today(), on: { input: (e) => { v.date = e.target.value; clear(); } } })), field("Time (optional)", h("input", { class: "input", type: "time", name: "time", value: v.time, on: { input: (e) => { v.time = e.target.value; } } }))] : [])); peek(); };
  /** Events always need a day. A task offers one only once there is something to date. */
  const peek = () => { more.hidden = v.kind !== "event" && !(v.kind === "task" && v.text.trim()); };
  extras();
  return h("form", { class: "capture", novalidate: true, on: { submit: (e) => { e.preventDefault();
      const day = $("[name=date]", more), item = { text: v.text, date: day?.value || "", time: v.time }, bad = validate(v.kind, { title: v.text, date: v.kind === "event" ? item.date : "" });
      if (bad.title) return fail(bad.title, input); if (bad.date) return fail(bad.date, day);
      const made = v.kind; Object.assign(v, { text: "", date: "", time: "" }); input.value = ""; onkept?.(); capture(made, item); } } },
    choices("Keep it as", `cap-kind-${where}`, KINDS, v.kind, (k) => { v.kind = k; input.placeholder = ask(); clear(); extras(); }, { hidden: true }),
    h("div", { class: "capture-line" }, input, h("button", { class: "btn gold", type: "submit" }, "Keep")), problem, more);
}
export function openCapture() { if ($("dialog[open]")) return; openDialog("Quick Capture", (close) => captureForm("dialog", { onkept: close, autofocus: true })); }
