import { announce, button, empty, h, icon, iconButton } from "../dom.js"; import { prefs, setPrefs, state } from "../store.js";
import { focusRun, groupTasks, moveItem, plural, progress, PROMPTS, tasksForToday, upcomingCountdowns, WIDGETS } from "../model.js";
import { dayNumber, daysBetween, greeting, longDate, monthGrid, monthYear, moon, relativeDay, today, weekdayShort } from "../dates.js";
import { constellationArt, dayArc, moonGlyph, scene } from "../art.js"; import { fresh } from "../actions.js"; import { openAdd, openEditor } from "../editors.js"; import { countdownArch, starsLit, taskRow } from "./parts.js";
import { infinityPanel } from "../infinity-panel.js";

const ui = { arranging: false, breathing: false };
const link = (label, to) => h("a", { class: "more", href: `#/${to}` }, label);
const head = (title, extra) => h("header", { class: "w-head" }, h("h2", {}, title), extra);

const bodies = {
  tasks(now, lit) {
    const mine = tasksForToday(state.tasks, now);
    return [head("Today", link("All tasks", "tasks")), mine.length ? h("ul", { class: "tasks" }, mine.map((t) => taskRow(t, now, { fresh: lit, where: "w-" }))) : empty({ compact: true, level: "h3", title: "Nothing asked of you yet", text: "Add one small thing and your first star appears above.", action: button("Add a task", "line", () => openEditor("task"), { icon: "plus" }) })];
  },
  countdown(now) {
    const c = upcomingCountdowns(state.countdowns, now)[0];
    return c ? [head("Next to arrive", link("All", "countdowns")), countdownArch(c, now)] : [head("Next to arrive"), empty({ compact: true, level: "h3", title: "No days in waiting", text: "Choose something to look forward to.", action: button("Add a countdown", "line", () => openEditor("countdown"), { icon: "plus" }) })];
  },
  agenda(now) {
    const list = state.events.filter((e) => e.date >= now).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || ""))).slice(0, 4);
    return [head("Coming up", link("Calendar", "calendar")), list.length ? h("ul", { class: "agenda" }, list.map((e) => h("li", {}, h("p", { class: "agenda-day" }, relativeDay(e.date, now), e.time && h("span", { class: "num" }, e.time)), h("button", { class: "linkish", type: "button", "aria-label": `Edit ${e.title}`, data: { fk: `ev-${e.id}` }, on: { click: () => openEditor("event", e) } }, e.title), e.place && h("p", { class: "hint" }, e.place)))) : empty({ compact: true, level: "h3", title: "The days are clear", text: "Events you add will gather here.", action: button("Add an event", "line", () => openEditor("event"), { icon: "plus" }) })];
  },
  goal(now, lit) {
    const g = state.goals.find((x) => !progress(x).complete) || state.goals[0]; if (!g) return [head("A goal in view"), empty({ compact: true, level: "h3", title: "No constellation yet", text: "Give a larger hope a few steps, and each becomes a star.", action: button("Add a goal", "line", () => openEditor("goal"), { icon: "plus" }) })];
    const p = progress(g), next = g.steps.find((x) => !x.done);
    return [head(g.title, link("All goals", "goals")), constellationArt(g.id, g.steps, { w: 620, h: 190, fresh: lit, label: `${p.done} of ${p.total} steps complete` }), h("p", {}, next ? [h("span", { class: "quiet" }, "Next star: "), next.title] : "Every star is lit.")];
  },
  focus(now) {
    const mins = state.focus.log.filter((l) => l.date === now).reduce((a, l) => a + l.minutes, 0), run = focusRun(state.focus.log, now);
    return [head("Focus"), h("p", { class: "figure num" }, String(mins), h("span", {}, mins === 1 ? "minute today" : "minutes today")), h("p", { class: "quiet" }, mins ? "Kept for one thing at a time." : run ? (run === 1 ? "You kept some time for focus yesterday." : `${plural(run, "day")} in a row, up to yesterday.`) : "One quiet stretch is a fine start."), h("a", { class: "btn line", href: "#/focus" }, icon("focus"), state.focus.active ? "Return to your session" : "Begin a session")];
  },
  journal(now) {
    const page = state.journal.find((j) => j.date === now), prompt = PROMPTS[daysBetween("2025-01-01", now) % PROMPTS.length];
    return [head("Tonight's page"), h("p", { class: "prompt" }, page ? (page.text.trim().slice(0, 130) || "Your page is open.") + (page.text.length > 130 ? "…" : "") : prompt), h("a", { class: "btn line", href: "#/journal?new" }, icon("pencil"), page ? "Continue writing" : "Write a page")];
  },
  month(now) {
    return [head(monthYear(now), link("Open", "calendar")), h("div", { class: "mini", "aria-hidden": "true" }, monthGrid(now)[0].map((d) => h("span", { class: "mini-day" }, weekdayShort(d)[0])), monthGrid(now).flat().map((d) => { const busy = state.events.some((e) => e.date === d) || state.countdowns.some((c) => c.date === d); return h("span", { class: `${d === now ? "is-now" : ""} ${d.slice(0, 7) !== now.slice(0, 7) ? "out" : ""} ${busy ? "busy" : ""}` }, String(dayNumber(d))); })),
      h("p", { class: "row small quiet" }, moonGlyph(moon(now).phase, 22), `${moon(now).name}. ${plural(state.events.filter((e) => e.date.slice(0, 7) === now.slice(0, 7)).length, "event")} this month.`)];
  },
  breath() {
    const orb = h("div", { class: `breath ${ui.breathing ? "on" : ""}`, "aria-hidden": "true" }, h("span"), h("span"), h("span"));
    const b = button(ui.breathing ? "Rest" : "Breathe with it", "line", () => { ui.breathing = !ui.breathing; orb.classList.toggle("on", ui.breathing); b.textContent = ui.breathing ? "Rest" : "Breathe with it"; if (ui.breathing) announce("Breathe in for four seconds, out for six. Repeat as long as you like."); }, { "data-fk": "breath" });
    return [head("One slow breath"), orb, h("p", { class: "quiet small" }, "In for four, out for six."), b];
  }
};

function arrangeBar(w, i, list) {
  const name = WIDGETS.find((x) => x.id === w.id).name, set = (next, said) => { setPrefs({ widgets: next }); announce(said); };
  const visible = list.map((x, k) => (x.on ? k : -1)).filter((k) => k > -1), at = visible.indexOf(i);
  return h("div", { class: "arrange-bar", role: "group", "aria-label": `Arrange ${name}` }, h("strong", {}, name),
    iconButton(`Move ${name} earlier`, "left", () => set(moveItem(list, i, visible[at - 1]), `${name} moved to place ${at} of ${visible.length}`), { disabled: at === 0, data: { fk: `mv-e-${w.id}` } }), iconButton(`Move ${name} later`, "right", () => set(moveItem(list, i, visible[at + 1]), `${name} moved to place ${at + 2} of ${visible.length}`), { disabled: at === visible.length - 1, data: { fk: `mv-l-${w.id}` } }),
    iconButton(w.size === "wide" ? `Make ${name} narrower` : `Make ${name} wider`, "wider", () => set(list.map((x, k) => (k === i ? { ...x, size: x.size === "wide" ? "small" : "wide" } : x)), `${name} is now ${w.size === "wide" ? "narrow" : "wide"}`), { data: { fk: `sz-${w.id}` } }), iconButton(`Hide ${name}`, "eyeoff", () => set(list.map((x, k) => (k === i ? { ...x, on: false } : x)), `${name} hidden`), { data: { fk: `hd-${w.id}` } }));
}

export function todayView(ctx) {
  const now = today(), time = new Date(), hour = time.getHours() + time.getMinutes() / 60, lit = fresh.take(), mine = tasksForToday(state.tasks, now), done = mine.filter((t) => t.done).length, list = prefs.widgets, late = groupTasks(state.tasks, now).overdue.length;
  const grid = h("div", { class: `widgets ${ui.arranging ? "arranging" : ""}` }, list.map((w, i) => { if (!w.on) return null;
    const el = h("section", { class: `panel widget w-${w.id} ${w.size}`, draggable: ui.arranging ? "true" : null, data: { id: w.id } }, ui.arranging && arrangeBar(w, i, list), h("div", { class: "w-body", inert: ui.arranging }, bodies[w.id](now, lit)));
    if (ui.arranging) { el.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", w.id); e.dataTransfer.effectAllowed = "move"; el.classList.add("lifted"); }); el.addEventListener("dragend", () => el.classList.remove("lifted")); el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("over"); }); el.addEventListener("dragleave", () => el.classList.remove("over"));
      el.addEventListener("drop", (e) => { e.preventDefault(); const from = list.findIndex((x) => x.id === e.dataTransfer.getData("text/plain")); if (from > -1 && from !== i) setPrefs({ widgets: moveItem(list, from, i) }); else el.classList.remove("over"); }); }
    return el; }));
  const hiddenOnes = list.filter((w) => !w.on);
  return h("div", { class: "today" },
    h("header", { class: "hero" }, h("div", { class: "hero-text" }, h("h1", { tabindex: "-1" }, `${greeting(time.getHours())}${state.name ? `, ${state.name}` : ""}.`), h("p", { class: "lead" }, `${longDate(now)}. ${moon(now).name}, ${starsLit(done, mine.length)}.`, late > 0 && ` ${plural(late, "task")} carried over.`), h("div", { class: "row hero-actions" }, button("Add", "gold", openAdd, { icon: "plus", "data-fk": "hero-add" }), h("a", { class: "btn line", href: "#/focus" }, icon("focus"), "Focus"))), dayArc(mine, { hour, iso: now, fresh: lit, height: 330 })),
    h("div", { class: "widget-top" }, h("h2", { class: "sr" }, "Your widgets"), ui.arranging && h("p", { class: "quiet" }, "Drag a panel, or use its buttons. Changes save as you make them."), button(ui.arranging ? "Done arranging" : "Arrange", ui.arranging ? "gold" : "line", () => { ui.arranging = !ui.arranging; ctx.redraw(); }, { icon: ui.arranging ? "check" : "arrange", "data-fk": "arrange" })),
    infinityPanel("layouts", { widgets: () => prefs.widgets, apply: widgets => setPrefs({ widgets }) }), grid,
    ui.arranging && h("section", { class: "tray" }, h("h2", {}, "Hidden widgets"), hiddenOnes.length ? h("div", { class: "row" }, hiddenOnes.map((w) => { const name = WIDGETS.find((x) => x.id === w.id).name; return button(`Show ${name}`, "line", () => { setPrefs({ widgets: list.map((x) => (x.id === w.id ? { ...x, on: true } : x)) }); announce(`${name} shown`); }, { icon: "plus" }); })) : h("p", { class: "quiet" }, "Everything is on show.")),
    list.every((w) => !w.on) && !ui.arranging && h("div", { class: "panel" }, empty({ scene: scene("sky"), title: "A clear sanctuary", text: "Every widget is hidden. Arrange your sanctuary to bring some back.", action: button("Arrange", "gold", () => { ui.arranging = true; ctx.redraw(); }) })));
}
