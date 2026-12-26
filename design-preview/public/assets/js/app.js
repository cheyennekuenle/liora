// The sanctuary shell: routes, navigation, redraws that keep your place, and calm failure.
import { $, button, empty, h, icon, iconButton, mark, notice, openDialog } from "./dom.js"; import { prefs, state, subscribe, trouble } from "./store.js"; import { applyLook } from "./themes.js"; import { nav } from "./actions.js"; import { openAdd } from "./editors.js"; import { openAppearance } from "./appearance.js"; import * as timer from "./focus-timer.js"; import { clock, plural } from "./model.js"; import { celebrate } from "./celebrate.js"; import { scene } from "./art.js";
import { todayView } from "./views/today.js"; import { calendarView } from "./views/calendar.js"; import { tasksView } from "./views/tasks.js"; import { journalView } from "./views/journal.js"; import { focusView } from "./views/focus.js"; import { goalsView } from "./views/goals.js"; import { countdownsView } from "./views/countdowns.js"; import { shareView } from "./views/share.js"; import { welcomeView } from "./views/welcome.js";
const ROUTES = { today: ["Today", todayView], calendar: ["Calendar", calendarView], tasks: ["Tasks", tasksView], journal: ["Journal", journalView], focus: ["Focus", focusView], goals: ["Goals", goalsView], countdowns: ["Countdowns", countdownsView], share: ["Share cards", shareView], welcome: ["Welcome", welcomeView] };
const MAIN = ["today", "calendar", "tasks", "journal", "focus", "goals", "countdowns"], DOCK = ["today", "calendar", "tasks", "journal"];
const main = $("#main"), bar = $("#bar"), dock = $("#dock"); let route = null, query = new URLSearchParams();
nav.go = (to) => { const hash = `#/${to}`; if (location.hash === hash) show(); else location.hash = hash; };

function lost() { return h("div", { class: "view" }, h("div", { class: "panel" }, empty({ scene: scene("lost"), level: "h1", title: "That page drifted off", text: "The address does not match anywhere in Liora.", action: h("a", { class: "btn gold", href: "#/today" }, "Return to today") }))); }
function failed(error) { console.error(error); return h("div", { class: "view" }, h("div", { class: "panel" }, empty({ scene: scene("lost"), level: "h1", title: "A cloud passed over", text: "This page could not be drawn. What you have added is still here.", action: h("div", { class: "row" }, button("Try again", "gold", () => redraw()), h("a", { class: "btn line", href: "#/today" }, "Return to today")) }))); }
const ctx = { get query() { return query; }, redraw: (fk) => redraw(fk), after: (fn) => requestAnimationFrame(fn) };

/** Rebuild the current page while keeping scroll, focus and caret where they were. */
function redraw(fk) {
  const active = document.activeElement, inside = main.contains(active), key = fk || (inside && active.dataset.fk), y = scrollY, caret = inside && "selectionStart" in active ? active.selectionStart : null; let view;
  try { view = ROUTES[route] ? ROUTES[route][1](ctx) : lost(); } catch (e) { view = failed(e); }
  main.replaceChildren(view); if (scrollY !== y) scrollTo(0, y); chrome();
  if (key || inside) { const to = key && $(`[data-fk="${CSS.escape(key)}"]`, main); (to || $("h1", main))?.focus({ preventScroll: true }); if (to && caret !== null && to.type === "text") to.setSelectionRange(caret, caret); }
}
function show() {
  const [path, q] = location.hash.replace(/^#\/?/, "").split("?"); query = new URLSearchParams(q); let to = path || "today"; if (!prefs.welcomed && to !== "welcome") to = "welcome"; const first = route === null; route = to;
  document.body.dataset.route = ROUTES[to] ? to : "lost"; document.title = `${ROUTES[to]?.[0] || "Not found"} · Liora`; main.classList.remove("arriving"); void main.offsetWidth; main.classList.add("arriving"); setTimeout(() => main.classList.remove("arriving"), 1400);
  scrollTo(0, 0); redraw(); if (!first) { const title = $("h1", main); if (title && !main.contains(document.activeElement)) title.focus({ preventScroll: true }); }
}
const chip = h("a", { class: "session-chip num", href: "#/focus", hidden: true });
timer.watch((a) => { chip.hidden = false; const left = clock(timer.remaining(a)); chip.textContent = a.pausedWith !== null ? `${left} paused` : left; });
function chrome() {
  const plain = route === "welcome"; bar.hidden = dock.hidden = $("#foot").hidden = plain; const here = (id) => (route === id ? "page" : null);
  for (const a of document.querySelectorAll("[data-to]")) { const c = here(a.dataset.to); if (c) a.setAttribute("aria-current", c); else a.removeAttribute("aria-current"); }
  $("#more")?.classList.toggle("here", !DOCK.includes(route)); const a = state.focus.active; chip.hidden = !a || route === "focus"; if (a) { chip.setAttribute("aria-label", "Focus session in progress. Open it."); chip.textContent = clock(timer.remaining(a)) + (a.pausedWith !== null ? " paused" : ""); }
}
const link = (id, withIcon) => h("a", { href: `#/${id}`, data: { to: id } }, withIcon && icon(id), h("span", {}, ROUTES[id][0]));
bar.append(h("a", { class: "mark", href: "/", "aria-label": "Liora, home" }, mark(), h("span", {}, "Liora")), h("nav", { class: "bar-nav", "aria-label": "Main" }, MAIN.map((id) => link(id))), h("div", { class: "bar-tools" }, chip, iconButton("Add", "plus", openAdd, { data: { fk: "bar-add" } }), iconButton("Your sanctuary: sky, motion and preview settings", "appearance", openAppearance, { data: { fk: "bar-look" } })));
dock.append(...DOCK.map((id) => link(id, true)), h("button", { type: "button", id: "more", on: { click: () => openDialog("More", (close) => h("nav", { class: "add-list", "aria-label": "More" }, [["focus", "One thing, unhurried"], ["goals", "Larger hopes, star by star"], ["countdowns", "Days to look forward to"], ["share", "Cards to send someone"]].map(([id, line]) => h("a", { class: "add-row", href: `#/${id}`, on: { click: close } }, icon(id), h("span", {}, h("strong", {}, ROUTES[id][0]), h("span", { class: "hint" }, line)), icon("right"))))) } }, icon("more"), h("span", {}, "More")));
$("#foot").append(h("p", {}, "Design preview with fictional sample data. What you add stays in this tab until you close it."), h("p", {}, h("a", { href: "#/share" }, "Share cards"), h("a", { href: "/system/" }, "Design system"), h("a", { href: "/pricing/" }, "Memberships")));

$("#skip").addEventListener("click", (e) => { e.preventDefault(); $("h1", main)?.focus(); });
timer.whenDone((entry) => { const run = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }]; celebrate({ title: "Aligned.", text: `${plural(entry.minutes, "minute")} given to ${entry.title}.`, id: entry.id, steps: run }); });
subscribe(() => { applyLook(); if (route) redraw(); });
addEventListener("hashchange", show);
addEventListener("error", (e) => { if (e.filename?.includes("/assets/js/")) notice("Something slipped. Your work is still here.", { kind: "trouble" }); });
applyLook(); show(); timer.run();
if (trouble.storage) notice("This browser is not letting Liora keep anything, so changes will vanish on reload.", { kind: "trouble" }); else if (trouble.restored) notice("Your last session could not be read, so the sample day is back.", { kind: "trouble" });
document.addEventListener("visibilitychange", () => { if (!document.hidden) timer.run(); });
