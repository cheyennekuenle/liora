// Pieces shared by several views.
import { h, icon } from "../dom.js"; import { toggleTask } from "../actions.js"; import { openEditor } from "../editors.js"; import { relativeDay, daysBetween } from "../dates.js"; import { waitPhase, plural } from "../model.js"; import { moonGlyph } from "../art.js";

export function starCheck({ id, checked, label, onchange, fk, fresh }) { return h("input", { type: "checkbox", class: `star ${fresh ? "lighting" : ""}`, checked, "aria-label": label, data: { fk: fk || `star-${id}` }, on: { change: onchange } }); }
export function taskRow(t, now, { day = false, fresh = null, where = "" } = {}) {
  const late = !t.done && t.date && t.date < now;
  return h("li", { class: `task-row ${t.done ? "done" : ""} ${t.north ? "north" : ""}` }, starCheck({ id: t.id, fk: `star-${where}${t.id}`, checked: t.done, fresh: fresh === t.id, label: t.title, onchange: () => toggleTask(t.id) }),
    h("div", { class: "task-body" }, h("button", { type: "button", class: "linkish", "aria-label": `Edit ${t.title}`, data: { fk: `edit-${where}${t.id}` }, on: { click: () => openEditor("task", t) } }, t.title),
      h("p", { class: "meta" }, t.north && h("span", { class: "north-tag" }, icon("north"), "North star"), late && h("span", { class: "late" }, `From ${relativeDay(t.date, now).toLowerCase()}`), day && t.date && !late && h("span", {}, relativeDay(t.date, now)), h("span", {}, t.area))),
    t.time && h("time", { class: "num when" }, t.time));
}
export function countdownArch(c, now, { big = false, level = "h3" } = {}) {
  const n = daysBetween(now, c.date);
  return h("div", { class: `arch window ${big ? "big" : ""}`, "data-theme": c.sky }, moonGlyph(waitPhase(c, now), big ? 46 : 34), h("p", { class: "days num" }, n === 0 ? "Today" : String(Math.abs(n))), h("p", { class: "unit" }, n === 0 ? "it is here" : n > 0 ? (n === 1 ? "day to go" : "days to go") : (n === -1 ? "day ago" : "days ago")), h(level, {}, c.title));
}
export const pageHead = (title, lead, ...actions) => h("header", { class: "page-head" }, h("div", {}, h("h1", { tabindex: "-1" }, title), lead && h("p", { class: "lead" }, lead)), actions.length > 0 && h("div", { class: "row" }, actions));
export const starsLit = (n, total) => (total ? `${n} of ${plural(total, "star")} lit` : "an open sky");
