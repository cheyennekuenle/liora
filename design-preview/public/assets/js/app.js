// The sanctuary shell: routes, navigation, redraws that keep your place, and calm failure.
import { $, announce, button, empty, h, icon, mark, notice, openDialog, still } from "./dom.js"; import { prefs, setPrefs, state, subscribe, trouble } from "./store.js"; import { applyLook, flipSky, isDark, themeName } from "./themes.js"; import { nav } from "./actions.js"; import { openCapture } from "./capture.js"; import { isSample, openAbout } from "./about.js"; import { inAccount, savingNote } from "./place.js"; import * as timer from "./focus-timer.js"; import * as watch from "./stopwatch.js"; import { arrivals, partName, stopclock } from "./time.js"; import { today } from "./dates.js"; import { clock, plural } from "./model.js"; import { celebrate } from "./celebrate.js"; import { scene } from "./art.js";
import { todayView } from "./views/today.js"; import { calendarView } from "./views/calendar.js"; import { tasksView } from "./views/tasks.js"; import { journalView } from "./views/journal.js"; import { focusView } from "./views/focus.js"; import { stopwatchView } from "./views/stopwatch.js"; import { goalsView } from "./views/goals.js"; import { countdownsView } from "./views/countdowns.js"; import { shareView } from "./views/share.js"; import { welcomeView } from "./views/welcome.js";
import { universeView } from "./views/universe.js"; import { plannerView } from "./views/planner.js"; import { habitsView } from "./views/habits.js"; import { notesView } from "./views/notes.js"; import { analyticsView } from "./views/analytics.js"; import { settingsView } from "./views/settings.js";
const ROUTES = { universe: ["My Universe", universeView], planner: ["Planner", plannerView], calendar: ["Calendar", calendarView], tasks: ["Tasks", tasksView], goals: ["Goals", goalsView], habits: ["Habits", habitsView], journal: ["Journal", journalView], notes: ["Notes", notesView], focus: ["Focus", focusView], countdowns: ["Countdowns", countdownsView], stopwatch: ["Stopwatch", stopwatchView], analytics: ["Analytics", analyticsView], settings: ["Settings", settingsView],
  today: ["The board", todayView], share: ["Share cards", shareView], welcome: ["Welcome", welcomeView] };
const GROUPS = [["universe"], ["planner", "calendar", "tasks", "goals", "habits"], ["countdowns", "focus", "stopwatch"], ["journal", "notes"], ["analytics", "settings"]], DOCK = ["universe", "planner", "journal"];
const LINES = { calendar: "The month and its moons", tasks: "Everything waiting to be lit", goals: "Larger hopes, star by star", habits: "Small things, returned to", notes: "Loose leaves and first sparks", focus: "One thing, unhurried, or a Pomodoro", stopwatch: "How long it really takes", analytics: "A look back, without a score", settings: "Sky, comfort and your data", countdowns: "Days to look forward to", today: "Your arrangeable widgets", share: "Cards to send someone" };
const main = $("#main"), bar = $("#bar"), dock = $("#dock"), rail = $("#rail"), door = document.body.dataset.door; let route = null, query = new URLSearchParams();
nav.go = (to) => { const hash = `#/${to}`; if (location.hash === hash) show(); else location.hash = hash; };

function lost() { return h("div", { class: "view" }, h("div", { class: "panel" }, empty({ scene: scene("lost"), level: "h1", title: "That page drifted off", text: "The address does not match anywhere in Liora.", action: h("a", { class: "btn gold", href: "#/universe" }, "Return to My Universe") }))); }
function failed(error) { console.error(error); return h("div", { class: "view" }, h("div", { class: "panel" }, empty({ scene: scene("lost"), level: "h1", title: "A cloud passed over", text: "This page could not be drawn. What you have added is still here.", action: h("div", { class: "row" }, button("Try again", "gold", () => redraw()), h("a", { class: "btn line", href: "#/universe" }, "Return to My Universe")) }))); }
const ctx = { get query() { return query; }, redraw: (fk) => redraw(fk), after: (fn) => requestAnimationFrame(fn) };

/** Rebuild the current page while keeping scroll, focus and caret where they were. */
function redraw(fk) {
  const active = document.activeElement, inside = main.contains(active), key = fk || (inside && active.dataset.fk), y = scrollY, caret = inside && "selectionStart" in active ? active.selectionStart : null; let view;
  try { view = ROUTES[route] ? ROUTES[route][1](ctx) : lost(); } catch (e) { view = failed(e); }
  main.replaceChildren(view); if (scrollY !== y) scrollTo(0, y); chrome();
  if (key || inside) { const to = key && $(`[data-fk="${CSS.escape(key)}"]`, main); (to || $("h1", main))?.focus({ preventScroll: true }); if (to && caret !== null && to.type === "text") to.setSelectionRange(caret, caret); }
}
function show() {
  const [path, q] = location.hash.replace(/^#\/?/, "").split("?"); query = new URLSearchParams(q); let to = path || "universe"; if (!prefs.welcomed && !door && to !== "welcome") to = "welcome"; const first = route === null; route = to;
  document.body.dataset.route = ROUTES[to] ? to : "lost"; document.title = `${ROUTES[to]?.[0] || "Not found"} · Liora`; main.classList.remove("arriving"); void main.offsetWidth; main.classList.add("arriving"); setTimeout(() => main.classList.remove("arriving"), 1400);
  scrollTo(0, 0); redraw(); if (!first) { const title = $("h1", main); if (title && !main.contains(document.activeElement)) title.focus({ preventScroll: true }); }
}
const chips = [0, 1].map(() => h("a", { class: "session-chip num", href: "#/focus", hidden: true }));
const chipText = (a) => { const left = clock(timer.remaining(a)), part = a.plan && a.phase !== "work" ? " rest" : ""; return a.pausedWith !== null ? `${left}${part} paused` : left + part; };
const watchChips = [0, 1].map(() => h("a", { class: "session-chip watch-chip num", href: "#/stopwatch", hidden: true, "aria-label": "Stopwatch running. Open it." }));
const watchTime = () => { for (const c of watchChips) { c.hidden = !watch.running() || route === "stopwatch"; if (!c.hidden) c.replaceChildren(icon("stopwatch"), stopclock(watch.reading())); } };
timer.watch((a) => { for (const c of chips) { c.hidden = route === "focus"; c.textContent = chipText(a); } });

/* Sidebar, compact bar and dock */
const wide = matchMedia("(min-width: 1280px)"), railOpen = () => prefs.rail === "open" || (prefs.rail !== "closed" && wide.matches);
const link = (id, label = ROUTES[id][0]) => h("a", { href: `#/${id}`, data: { to: id, tip: label } }, icon(id), h("span", {}, label));
const skySwitch = (cls) => h("button", { type: "button", class: `sky-switch ${cls}`, on: { click: () => announce(`${themeName(flipSky())} sky`) } });
const previewLabel = (cls) => h("button", { type: "button", class: `preview-label ${cls}`, on: { click: openAbout } });
const railToggle = h("button", { type: "button", class: "btn icon rail-toggle", on: { click: () => setPrefs({ rail: railOpen() ? "closed" : "open" }) } }, icon("rail"));
rail.append(h("div", { class: "rail-top" }, h("a", { class: "mark", href: "#/universe", "aria-label": "Liora, My Universe" }, mark(), h("span", {}, "Liora")), railToggle),
  h("button", { type: "button", class: "rail-capture", "aria-keyshortcuts": "Control+K Meta+K", data: { tip: "Quick Capture" }, on: { click: openCapture } }, icon("plus"), h("span", {}, "Quick Capture")),
  h("nav", { "aria-label": "Main" }, GROUPS.map((g) => h("ul", {}, g.map((id) => h("li", {}, link(id)))))), h("div", { class: "rail-foot" }, chips[0], watchChips[0], skySwitch("in-rail"), previewLabel("in-rail")));
bar.append(h("a", { class: "mark", href: "#/universe", "aria-label": "Liora, My Universe" }, mark(), h("span", {}, "Liora")), h("div", { class: "bar-tools" }, chips[1], watchChips[1], previewLabel("in-bar"), skySwitch("btn icon")));
const moreSheet = () => openDialog("Everywhere in Liora", (close) => h("nav", { class: "add-list", "aria-label": "More" }, ["countdowns", "focus", "stopwatch", "calendar", "tasks", "goals", "habits", "notes", "analytics", "settings", "today", "share"].map((id) => h("a", { class: "add-row", href: `#/${id}`, "aria-current": route === id ? "page" : null, on: { click: close } }, icon(id), h("span", {}, h("strong", {}, ROUTES[id][0]), h("span", { class: "hint" }, LINES[id])), icon("right")))));
dock.append(link("universe", "Universe"), link("planner"), h("button", { type: "button", class: "dock-add", "aria-label": "Quick Capture", on: { click: openCapture } }, icon("plus")), link("journal"), h("button", { type: "button", id: "more", on: { click: moreSheet } }, icon("more"), h("span", {}, "More")));
$("#foot").append(h("p", {}, inAccount() ? "What you add is encrypted and saved to your account." : "Design preview. What you add stays in this tab until you close it."), h("p", {}, h("a", { href: "#/countdowns" }, "Countdowns"), h("a", { href: "#/share" }, "Share cards"), h("a", { href: "/system/" }, "Design system"), h("a", { href: "/" }, "Liora's front page")));
function chrome() {
  const plain = route === "welcome", open = railOpen(), dark = isDark(), a = state.focus.active; rail.hidden = bar.hidden = dock.hidden = $("#foot").hidden = plain; document.body.dataset.rail = open ? "open" : "closed";
  for (const el of document.querySelectorAll("[data-to]")) { if (el.dataset.to === route) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); }
  railToggle.setAttribute("aria-expanded", String(open)); railToggle.setAttribute("aria-label", open ? "Collapse the sidebar" : "Expand the sidebar"); railToggle.title = open ? "Collapse" : "Expand";
  for (const el of document.querySelectorAll(".sky-switch")) { const label = dark ? "Day sky" : "Night sky"; el.replaceChildren(icon(dark ? "sun" : "appearance"), h("span", {}, label)); el.setAttribute("aria-label", dark ? "Switch to the light, day sky" : "Switch to the dark, night sky"); el.dataset.tip = label; }
  for (const el of document.querySelectorAll(".preview-label")) { if (inAccount()) { el.replaceChildren(h("i", { "aria-hidden": "true" }), h("span", {}, "Encrypted", h("small", { data: { saving: "" } }, savingNote()))); el.setAttribute("aria-label", "How Liora keeps your data"); el.dataset.tip = "How Liora keeps your data"; continue; } el.replaceChildren(h("i", { "aria-hidden": "true" }), h("span", {}, "Design preview", h("small", {}, isSample() ? "Showing sample data" : "Kept in this tab only"))); el.setAttribute("aria-label", `Design preview, ${isSample() ? "showing sample data" : "kept in this tab only"}. What is real here?`); el.dataset.tip = "About this preview"; }
  $("#more").classList.toggle("here", !DOCK.includes(route)); for (const c of chips) { c.hidden = !a || route === "focus"; if (a) { c.setAttribute("aria-label", "Focus session in progress. Open it."); c.textContent = chipText(a); } } watchTime();
}
wide.addEventListener("change", chrome);
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); if (route !== "welcome") openCapture(); } });

/** Once per visit, the clouds part. Never blocks a click, and never plays when motion is still. */
function entrance() {
  try { if (sessionStorage.getItem("liora.preview.entered")) return; sessionStorage.setItem("liora.preview.entered", "1"); } catch { return; }
  if (still() || route !== "universe") return; const veil = h("div", { class: "entrance", "aria-hidden": "true" }, h("i"), h("i"), h("i")); document.body.append(veil); setTimeout(() => veil.remove(), 3600);
}

$("#skip").addEventListener("click", (e) => { e.preventDefault(); $("h1", main)?.focus(); });
timer.whenDone((entry) => { const run = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }]; celebrate({ title: "Aligned.", text: `${plural(entry.minutes, "minute")} given to ${entry.title}.`, id: entry.id, steps: run }); });
timer.whenTurned((was, a) => {
  if (!a) return notice("Your Pomodoro is complete. Rest well.");
  if (was.phase === "work" && a.phase === "long") return celebrate({ title: "Aligned.", text: `${plural(a.plan.rounds, "round")} given to ${a.title}. Now a long rest.`, id: `${a.title}-${a.endsAt}`, steps: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }] });
  notice(`${partName(a)}${a.pausedWith !== null ? " is ready" : ""}: ${plural(a.minutes, "minute")}.`, a.pausedWith !== null ? { action: { label: "Begin", run: timer.resume } } : {});
});
/** Looks at the clock once a second: the stopwatch in the navigation, days that arrive, and midnight. */
let looked = Date.now(), shown = today();
setInterval(() => {
  watchTime(); const now = Date.now(), here = arrivals(state.countdowns, looked, now), typing = document.activeElement?.matches("input:not([type=checkbox], [type=radio]), textarea"); looked = now;
  for (const c of here) notice(`${c.title} is here.`); if ((here.length || shown !== today()) && route && !typing) { shown = today(); redraw(); }
}, 1000);
subscribe(() => { applyLook(); if (route) redraw(); });
addEventListener("hashchange", show);
addEventListener("error", (e) => { if (e.filename?.includes("/assets/js/")) notice("Something slipped. Your work is still here.", { kind: "trouble" }); });
applyLook(); show(); entrance(); timer.run();
if (trouble.storage) notice("This browser is not letting Liora keep anything, so changes will vanish on reload.", { kind: "trouble" }); else if (trouble.restored) notice("Your last session could not be read, so the sample day is back.", { kind: "trouble" });
document.addEventListener("visibilitychange", () => { if (!document.hidden) timer.run(); });
