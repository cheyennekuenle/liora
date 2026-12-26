// One form engine for tasks, events, countdowns and goals: same fields, same checks, same feel.
import { $, button, choices, field, h, icon, notice, openDialog } from "./dom.js";
import { AREAS, newId, RITUAL_TIMES, validate } from "./model.js"; import { clip, remove, save } from "./actions.js"; import { state } from "./store.js"; import { addDays, today } from "./dates.js"; import { themePicker } from "./themes.js"; import { lookPicker } from "./looks.js"; import { OCCASIONS } from "./time.js"; import { countdownArch } from "./countdown-window.js";

const NAMES = { task: "task", event: "event", countdown: "countdown", goal: "goal", ritual: "ritual", note: "note" };
const blank = (type, seed) => ({ title: "", date: type === "event" ? today() : type === "task" ? today() : "", time: "", end: "", place: "", area: "Home", note: "", north: false, sky: "elysian", why: "", by: "", steps: "", when: "dawn", kind: "note", text: "", pinned: false, occasion: "", style: "moon", tint: "own", ...seed });

function fields(type, v, e) {
  const input = (key, props = {}) => h("input", { class: "input", type: "text", name: key, value: v[key] ?? "", autocomplete: "off", on: { input: (x) => { v[key] = x.target.value; } }, ...props });
  const area = (key, props = {}) => h("textarea", { class: "input", name: key, value: v[key] ?? "", on: { input: (x) => { v[key] = x.target.value; } }, ...props });
  const title = (label, placeholder) => field(label, input("title", { required: true, maxlength: 140, placeholder, autofocus: true }), { error: e.title });
  if (type === "task") return [title("What needs doing?", "Water the orchids"), h("div", { class: "pair" }, field("Date (optional)", input("date", { type: "date" }), { error: e.date, hint: "Leave empty for someday" }), field("Time (optional)", input("time", { type: "time" }), { error: e.time })),
    choices("Area", "area", AREAS.map((a) => ({ id: a, label: a })), v.area, (x) => { v.area = x; }), field("Note (optional)", area("note")),
    h("label", { class: "switch" }, h("span", {}, h("span", { class: "label" }, "North star"), h("span", { class: "hint", style: { display: "block" } }, "What matters most that day")), h("input", { type: "checkbox", role: "switch", checked: v.north, on: { change: (x) => { v.north = x.target.checked; } } }))];
  if (type === "event") return [title("What is happening?", "Supper with friends"), field("Date", input("date", { type: "date", required: true }), { error: e.date }), h("div", { class: "pair" }, field("Starts (optional)", input("time", { type: "time" }), { error: e.time }), field("Ends (optional)", input("end", { type: "time" }), { error: e.end })), field("Place (optional)", input("place"))];
  if (type === "countdown") return [title("What are you counting towards?", "The lake house"), choices("What kind of day?", "occasion", OCCASIONS, v.occasion, (x) => { v.occasion = x; }), h("div", { class: "pair" }, field("Date", input("date", { type: "date", required: true }), { error: e.date }), field("Time (optional)", input("time", { type: "time" }), { hint: "Counts to the second" })), ...countdownLook(v), field("Note (optional)", area("note")),
    h("label", { class: "switch" }, h("span", {}, h("span", { class: "label" }, "Show in My Universe"), h("span", { class: "hint", style: { display: "block" } }, "Keeps it at the top, under your morning sky")), h("input", { type: "checkbox", role: "switch", name: "pinned", checked: !!v.pinned, on: { change: (x) => { v.pinned = x.target.checked; } } }))];
  if (type === "ritual") return [title("What would you like to return to?", "Ten slow stretches"), choices("When does it belong?", "when", RITUAL_TIMES, v.when, (x) => { v.when = x; })];
  if (type === "note") return [choices("Keep it as", "note-kind", [{ id: "note", label: "Note" }, { id: "idea", label: "Idea" }], v.kind, (x) => { v.kind = x; }), field("What would you like to keep?", area("text", { rows: 6, autofocus: true }), { error: e.title }), h("label", { class: "switch" }, h("span", { class: "label" }, "Keep at the top"), h("input", { type: "checkbox", role: "switch", checked: v.pinned, on: { change: (x) => { v.pinned = x.target.checked; } } }))];
  return [title("What are you working towards?", "Swim across the bay"), field("Why it matters (optional)", input("why", { placeholder: "A sentence to come back to" })), field("Hoped for by (optional)", input("by", { type: "date" })), field("Steps", area("steps", { rows: 6, placeholder: "One step on each line" }), { error: e.steps, hint: "Two to nine. Each becomes a star." })];
}
/** Sky, form and colour, beside a window that shows them together. */
function countdownLook(v) {
  const show = h("div", { class: "look-show", "aria-hidden": "true" }), paint = () => show.replaceChildren(countdownArch({ sky: v.sky, style: v.style, tint: v.tint, title: v.title.trim() || "Your day", date: addDays(today(), 12), since: addDays(today(), -18) }, today(), { level: "p" })), set = (patch) => { Object.assign(v, patch); paint(); }; paint();
  return [themePicker("countdown-sky", (sky) => set({ sky }), { value: v.sky, legend: "Its sky" }), h("div", { class: "look-pair" }, h("div", { class: "stack" }, lookPicker("countdown", v, set)), show)];
}
/** Opens the form for a new item, or for `item` when editing. */
export function openEditor(type, item = null, seed = {}) {
  const v = item ? { ...blank(type), ...item } : blank(type, seed); if (type === "goal" && item) v.steps = item.steps.map((x) => x.title).join("\n");
  openDialog(`${item ? "Edit" : "New"} ${NAMES[type]}`, (close) => {
    const form = h("form", { class: "stack", style: { "--space": "1.2rem" }, novalidate: true });
    const draw = (errors = {}) => { form.replaceChildren(...fields(type, v, errors), h("footer", { class: "row" }, h("button", { class: "btn gold", type: "submit" }, item ? "Save changes" : `Add ${NAMES[type]}`), button("Cancel", "plain", close), item && button("Remove", "plain danger", () => { close(); remove(type, item.id); }, { icon: "trash" }))); };
    form.addEventListener("submit", (event) => { event.preventDefault(); if (type === "note") v.title = v.text; const errors = validate(type, v);
      if (Object.keys(errors).length) { draw(errors); $('[aria-invalid="true"]', form)?.focus(); return; }
      const title = v.title.trim(), id = item?.id || newId(); let made;
      if (type === "task") made = { id, title, date: v.date || null, time: v.time, area: v.area, note: v.note.trim(), north: v.north, done: item?.done || false, doneOn: item?.doneOn || null };
      if (type === "event") made = { id, title, date: v.date, time: v.time, end: v.end, place: v.place.trim() };
      if (type === "countdown") made = { ...item, id, title, date: v.date, time: v.time || "", since: item?.since || today(), sky: v.sky, occasion: v.occasion, style: v.style, tint: v.tint, pinned: !!v.pinned, note: v.note.trim() };
      if (type === "goal") { const old = [...(item?.steps || [])]; made = { id, title, why: v.why.trim(), by: v.by || null, steps: v.steps.split("\n").map((x) => x.trim()).filter(Boolean).map((t, i) => { const at = old.findIndex((x) => x.title === t), keep = at > -1 ? old.splice(at, 1)[0] : null; return keep || { id: newId() + i, title: t, done: false, doneOn: null }; }) }; }
      if (type === "ritual") made = { id, title, when: v.when, kept: item?.kept || [] };
      if (type === "note") made = { id, kind: v.kind, text: v.text.trim(), date: item?.date || today(), pinned: v.pinned };
      const said = type === "note" ? clip(title, 40) : title; close(); save(type, made); notice(item ? `Saved “${said}”.` : `Added “${said}”.`); });
    draw(); return form;
  });
}
export function openAdd() {
  openDialog("Add to your sky", (close) => h("div", { class: "add-list" }, [["task", "Task", "Something to finish", "tasks"], ["event", "Event", "Somewhere to be", "calendar"], ["countdown", "Countdown", "A day to look forward to", "countdowns"], ["goal", "Goal", "Something larger, in steps", "goals"], ["ritual", "Ritual", "Something to return to each day", "habits"], ["note", "Note or idea", "Something worth keeping", "notes"]].map(([type, name, line, i]) =>
    h("button", { type: "button", class: "add-row", on: { click: () => { close(); openEditor(type); } } }, icon(i), h("span", {}, h("strong", {}, name), h("span", { class: "hint" }, line)), icon("right")))));
}
export const findItem = (kind, id) => state[{ task: "tasks", event: "events", countdown: "countdowns", goal: "goals", ritual: "rituals", note: "notes" }[kind]].find((x) => x.id === id);
