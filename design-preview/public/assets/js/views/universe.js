// My Universe: the page Liora opens on. One descent, from morning sky, through cloud, into night and back to light.
import { button, choices, h, icon } from "../dom.js"; import { prefs, state } from "../store.js"; import { PERSONA } from "../demo.js";
import { constellation as shape, duration, focusRun, groupTasks, itemsOn, journey, keptIn, lastDays, milestones, plural, progress, PROMPTS, RITUAL_TIMES, tasksForToday, upcomingCountdowns } from "../model.js";
import { addDays, dayMonth, dayNumber, daysBetween, fullDate, greeting, longDate, moon, principalPhase, relativeDay, shortDate, today, weekdayShort } from "../dates.js";
import { clip, fresh, toggleRitual, toggleStep, toggleTask } from "../actions.js"; import { findItem, openEditor } from "../editors.js"; import { captureForm } from "../capture.js"; import { moonGlyph } from "../art.js"; import { orbit, orbitKey } from "../orbit.js"; import { starMap } from "../starmap.js"; import { sampleTag } from "../about.js";
import { countdownArch, starCheck, taskRow } from "./parts.js"; import { focusParts } from "./focus.js"; import { OPENINGS } from "./journal.js"; import { timersPart } from "./timers-part.js"; import { countdownParts } from "../time.js";

const ui = { goal: null, day: null };
const more = (label, to) => h("a", { class: "more", href: `#/${to}` }, label);
const head = (id, title, lead, ...extra) => h("header", { class: "part-head" }, h("div", {}, h("h2", { id }, title), lead && h("p", { class: "lead" }, lead)), h("div", { class: "part-links" }, extra));
const part = (id, cls, ...kids) => h("section", { class: `part ${cls}`, "aria-labelledby": id }, kids);
const blank = (text, label, act) => h("div", { class: "blank" }, h("p", {}, text), button(label, "line", act, { icon: "plus" }));
export const callName = () => state.name || (state.source === "sample" ? PERSONA : "");
/** Keeps slow, endless motion in step when the page is redrawn, so clouds never jump. */
const flowing = () => ({ "--flow": `${-Math.round(performance.now())}ms` });

/** The day in a sentence or two, with the parts worth opening as links. */
function overview(now, hour) {
  const mine = tasksForToday(state.tasks, now), left = mine.filter((t) => !t.done).length, late = groupTasks(state.tasks, now).overdue.length, meet = state.events.filter((e) => e.date === now && (!e.time || Number(e.time.slice(0, 2)) + Number(e.time.slice(3)) / 60 >= hour)).sort((a, b) => (a.time || "").localeCompare(b.time || "")), day = upcomingCountdowns(state.countdowns, now)[0], n = day && daysBetween(now, day.date);
  const a = (text, to) => h("a", { href: `#/${to}` }, text), out = [];
  if (left) out.push(a(plural(left, "star"), "tasks"), ` still to light${late ? `, ${late === 1 ? "one" : late} carried over` : ""}. `); else out.push(mine.length ? "Every star of today is lit. " : "Nothing is asked of you yet. ");
  if (meet.length) out.push(a(meet[0].title, "calendar"), meet[0].time ? ` at ${meet[0].time}${meet.length > 1 ? `, then ${plural(meet.length - 1, "more appointment")}` : ""}. ` : " today. ");
  if (day) out.push(a(day.title, "countdowns"), n === 0 ? " is here today." : n === 1 ? " is tomorrow." : ` is ${plural(day.time ? countdownParts(day).days : n, "day")} away.`);
  return h("p", { class: "overview" }, out);
}
function morning(now, hour) {
  const name = callName();
  return h("section", { class: "morning", "aria-labelledby": "u-sky" },
    h("p", { class: "sky-name-line", id: "u-sky" }, "Your Morning Sky", sampleTag()),
    h("h1", { tabindex: "-1" }, `${greeting(Math.floor(hour))}${name ? "," : "."}`, name && h("span", {}, `${name}.`)),
    h("p", { class: "sky-date" }, moonGlyph(moon(now).phase, 24), h("span", {}, `${longDate(now)}, ${moon(now).name.toLowerCase()}`)), overview(now, hour),
    h("section", { class: "quick-capture", "aria-labelledby": "u-cap" }, h("h2", { id: "u-cap" }, "Quick Capture"), captureForm("home")));
}
function dayLedger(now, lit) {
  const mine = tasksForToday(state.tasks, now), first = mine.filter((t) => t.north), rest = mine.filter((t) => !t.north), meet = state.events.filter((e) => e.date === now).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  const col = (title, cls, body) => h("div", { class: cls }, h("h3", {}, title), body), rows = (list) => h("ul", { class: "tasks" }, list.map((t) => taskRow(t, now, { fresh: lit, where: "u-" })));
  return part("u-orbit", "orbit-part", head("u-orbit", "Today's Orbit", null, orbitKey(), more("Open Planner", "planner")), h("div", { class: "ledger-3" },
    col("Priorities", "first", first.length ? rows(first) : h("p", { class: "quiet" }, "No north star yet. Open any task to choose what matters most.")),
    col("Tasks", "", rest.length ? rows(rest) : blank("Nothing else is waiting.", "Add a task", () => openEditor("task"))),
    col("Appointments", "", meet.length ? h("ul", { class: "agenda" }, meet.map((e) => h("li", {}, h("p", { class: "agenda-day num" }, e.time ? `${e.time}${e.end ? ` to ${e.end}` : ""}` : "All day"), h("button", { class: "linkish", type: "button", "aria-label": `Edit ${e.title}`, data: { fk: `u-ev-${e.id}` }, on: { click: () => openEditor("event", e) } }, e.title), e.place && h("p", { class: "hint" }, e.place)))) : blank("Nowhere to be.", "Add an event", () => openEditor("event")))));
}
function constellation(ctx, lit, points) {
  const goals = state.goals, g = goals.find((x) => x.id === ui.goal) || goals.find((x) => !progress(x).complete) || goals[0]; ui.goal = g?.id ?? null;
  if (!g) return part("u-stars", "night", h("div", { class: "night-out", "aria-hidden": "true", style: flowing() }, h("i")), head("u-stars", "Your Constellation", "Every larger hope has a shape. This is where yours appears."), blank("Name a goal and give it a few steps. Each step becomes a star.", "Add a goal", () => openEditor("goal")));
  const p = progress(g), next = g.steps.find((x) => !x.done), at = points(g.id, g.steps.length);
  return part("u-stars", "night", h("div", { class: "night-stars", "aria-hidden": "true", style: flowing() }, Array.from({ length: 22 }, () => h("i"))),
    h("div", { class: "night-out", "aria-hidden": "true", style: flowing() }, h("i")),
    head("u-stars", "Your Constellation", "Light a star when a milestone is behind you. Neighbours join.", sampleTag(), more("All goals", "goals")),
    goals.length > 1 && choices("Goal in view", "u-goal", goals.map((x) => ({ id: x.id, label: x.title })), g.id, (id) => { ui.goal = id; ctx.redraw(); }, { hidden: true }),
    h("div", { class: "night-foot" }, h("p", { class: "night-count" }, h("span", { class: "num" }, String(p.done)), ` of ${p.total} lit`), h("p", {}, p.complete ? "Complete. Every star is joined." : ["Next star: ", h("strong", {}, next.title), g.by && `. Hoped for by ${dayMonth(g.by)}.`]), g.why && h("p", { class: "why" }, g.why)),
    starMap(g.steps.map((x, i) => ({ x: at[i].x, y: at[i].y, lit: x.done, fresh: lit === x.id, node: starCheck({ id: `u-${g.id}-${x.id}`, checked: x.done, fresh: lit === x.id, label: x.title, onchange: () => toggleStep(g.id, x.id) }), label: h("span", { class: "map-label", "aria-hidden": "true" }, x.title) })), { label: `Milestones for ${g.title}`, cls: p.complete ? "whole" : "" }));
}
function calendar(ctx, now) {
  const days = Array.from({ length: 14 }, (_, i) => addDays(now, i)); if (!days.includes(ui.day)) ui.day = itemsOn(state, days[1]).length ? days[1] : now; const list = itemsOn(state, ui.day), ahead = state.events.filter((e) => e.date > now).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || ""))).slice(0, 5);
  const KIND = { event: "Event", task: "Task", countdown: "Countdown" };
  return part("u-cal", "calendar-part", head("u-cal", "Celestial Calendar", "Fourteen days, each under its own moon.", sampleTag(), more("Open Calendar", "calendar")),
    h("ol", { class: "moons" }, days.map((d, i) => { const items = itemsOn(state, d), phase = principalPhase(d); return h("li", { style: { "--rise": Math.sin(Math.PI * i / 13) } }, h("button", { type: "button", class: "moon-day", "aria-pressed": d === ui.day ? "true" : "false", "aria-label": `${fullDate(d)}. ${phase || moon(d).name}. ${items.length ? plural(items.length, "thing", "things") + " planned" : "Nothing planned"}`, data: { fk: `u-day-${d}` }, on: { click: () => { ui.day = d; ctx.redraw(); } } },
      h("span", { class: "moon-wd" }, i === 0 ? "Today" : weekdayShort(d)), moonGlyph(moon(d).phase, 38), h("span", { class: "moon-n num" }, String(dayNumber(d))), h("span", { class: "pips" }, items.slice(0, 4).map((x) => h("span", { class: `pip ${x.kind} ${x.done ? "done" : ""}` }))))); })),
    h("div", { class: "cal-below" }, h("div", { class: "cal-day" }, h("h3", {}, ui.day === now ? "Today" : ui.day === days[1] ? "Tomorrow" : longDate(ui.day)), list.length ? h("ul", { class: "day-list" }, list.map((x) => h("li", {}, x.kind === "task" ? starCheck({ id: `u-cal-${x.id}`, checked: x.done, label: x.title, onchange: () => toggleTask(x.id) }) : h("span", { class: "pip-box" }, h("span", { class: `pip ${x.kind}`, "aria-hidden": "true" })), h("div", {}, h("button", { class: "linkish", type: "button", "aria-label": `Edit ${x.title}`, data: { fk: `u-side-${x.id}` }, on: { click: () => openEditor(x.kind, findItem(x.kind, x.id)) } }, x.title), h("p", { class: "meta" }, [x.time && x.end ? `${x.time} to ${x.end}` : x.time, x.place, KIND[x.kind]].filter(Boolean).join(", ")))))) : h("p", { class: "quiet" }, "A clear day. Keep it, or give it something."), button("Add to this day", "plain", () => openEditor("event", null, { date: ui.day }), { icon: "plus", "aria-label": `Add an event on ${longDate(ui.day)}`, "data-fk": "u-cal-add" })),
      h("div", { class: "cal-ahead" }, h("h3", {}, "Coming up"), ahead.length ? h("ul", {}, ahead.map((e) => h("li", {}, h("span", { class: "ahead-day" }, relativeDay(e.date, now)), h("button", { class: "linkish", type: "button", "aria-label": `Edit ${e.title}`, data: { fk: `u-ahead-${e.id}` }, on: { click: () => openEditor("event", e) } }, e.title), h("span", { class: "num quiet" }, e.time || "All day")))) : h("p", { class: "quiet" }, "Nothing further ahead."))));
}
function moments(now) {
  const list = upcomingCountdowns(state.countdowns, now).slice(0, 4);
  return part("u-mom", "moments-part", head("u-mom", "Moments That Matter", list.length ? "The nearer the day, the larger its window." : "Days worth waiting for.", sampleTag(), more("All countdowns", "countdowns"), button("New", "plain", () => openEditor("countdown"), { icon: "plus", "aria-label": "New countdown", "data-fk": "u-cd-new" })),
    list.length ? h("ul", { class: "moment-row" }, list.map((c) => h("li", {}, countdownArch(c, now, { level: "h3" }), h("div", { class: "under" }, h("p", { class: "small" }, fullDate(c.date)), button("Edit", "plain", () => openEditor("countdown", c), { "aria-label": `Edit ${c.title}`, "data-fk": `u-cd-${c.id}` }))))) : blank("A birthday, a journey, a first night.", "Choose a day", () => openEditor("countdown")));
}
function rituals(now, lit) {
  const days = lastDays(now, 7), all = state.rituals, kept = all.filter((r) => r.kept.includes(now)).length;
  return part("u-rit", "rituals-part", head("u-rit", "Daily Rituals", all.length ? (kept === all.length ? "All kept. The day is well held." : `${kept} of ${all.length} kept today.`) : "Small things, returned to.", sampleTag(), more("All habits", "habits")),
    all.length ? RITUAL_TIMES.map((t) => { const mine = all.filter((r) => r.when === t.id); return mine.length > 0 && h("div", { class: "ritual-group" }, h("h3", {}, t.label), h("ul", {}, mine.map((r) => h("li", { class: r.kept.includes(now) ? "kept" : "" }, h("label", {}, starCheck({ id: `u-r-${r.id}`, checked: r.kept.includes(now), fresh: lit === r.id, label: r.title, onchange: () => toggleRitual(r.id) }), h("span", { class: "ritual-name", "aria-hidden": "true" }, r.title)), h("span", { class: "week-dots", role: "img", "aria-label": `Kept ${keptIn(r, days)} of the last 7 days` }, days.map((d) => h("i", { class: `${r.kept.includes(d) ? "on" : ""} ${d === now ? "is-now" : ""}` }))))))); }) : blank("A glass of water. Ten pages. Lamps low by ten.", "Add a ritual", () => openEditor("ritual")));
}
function sanctuary(now) {
  const page = state.journal.find((j) => j.date === now), last = [...state.journal].filter((j) => j.date < now && j.text.trim()).sort((a, b) => b.date.localeCompare(a.date))[0], prompt = PROMPTS[daysBetween("2025-01-01", now) % PROMPTS.length];
  return part("u-san", "sanctuary-part", h("div", { class: "alcove" }, h("span", { class: "alcove-moon", "aria-hidden": "true" }, moonGlyph(moon(now).phase, 54)), h("h2", { id: "u-san" }, "The Sanctuary"), h("p", { class: "prompt" }, page?.text.trim() ? `“${clip(page.text, 110)}”` : prompt),
    h("a", { class: "btn gold", href: "#/journal?new" }, icon("pencil"), page ? "Return to today's page" : "Write today's page"),
    h("ul", { class: "openings" }, OPENINGS.map((o) => h("li", {}, h("a", { href: `#/journal?new&open=${o.id}` }, h("strong", {}, o.label), h("span", { class: "hint" }, o.hint), icon("right"))))),
    last && h("p", { class: "small quiet" }, `${relativeDay(last.date, now)} you wrote: “${clip(last.text, 74)}”`), h("p", { class: "small quiet lock" }, "Preview pages are not encrypted yet.")));
}
function focusSpace(ctx, now) {
  const parts = focusParts(ctx), mins = state.focus.log.filter((l) => l.date === now).reduce((a, l) => a + l.minutes, 0), run = focusRun(state.focus.log, now);
  return part("u-foc", "focus-part", parts.sky, h("div", { class: "focus-words" }, head("u-foc", "Focus Space", parts.active ? null : "Choose one thing. When the moon has crossed the sun, you are done."), parts.controls, h("p", { class: "small quiet" }, mins ? `${duration(mins)} kept today. ` : run > 1 ? `${plural(run, "day")} in a row, up to yesterday. ` : run ? "You kept some time yesterday. " : "", more("All sessions", "focus"))));
}
function journeyPart(now) {
  const all = milestones(state.goals), seen = all.slice(-5), j = journey(state, now), g = state.goals.find((x) => !progress(x).complete), ahead = g?.steps.find((x) => !x.done), num = (t) => h("span", { class: "num figure-in" }, t);
  const list = [...seen.map((m) => ({ lit: true, label: [h("strong", {}, m.title), h("span", {}, `${shortDate(m.date)}, ${m.goal}`)] })), ...(ahead ? [{ lit: false, label: [h("strong", {}, ahead.title), h("span", {}, "Next to be lit")] }] : [])], n = list.length;
  return part("u-jou", "journey-part", head("u-jou", "Your Journey", null, sampleTag("Sample history"), more("See analytics", "analytics")),
    !(j.stars + j.tasks + j.minutes + j.rituals + j.pages) ? h("p", { class: "journey-line" }, "Your first star is still ahead of you.") : h("p", { class: "journey-line" }, "In thirty days you lit ", num(plural(j.stars + j.tasks, "star")), ", gave ", num(duration(j.minutes)), " to one thing at a time, kept ", num(plural(j.rituals, "ritual")), " and wrote ", num(plural(j.pages, "page")), "."),
    n > 1 ? starMap(list.map((m, i) => ({ x: .07 + .86 * (i / (n - 1)), y: .8 - .6 * (i / (n - 1)) + (i % 2 ? .06 : -.05), lit: m.lit, node: h("i", { class: "way", "aria-hidden": "true" }), label: h("span", { class: "map-label" }, m.label) })), { label: "Milestones, oldest first", cls: "climb" }) : h("p", { class: "quiet" }, "As goals gain lit stars, the path you have climbed is drawn here."));
}

export function universeView(ctx) {
  const now = today(), t = new Date(), hour = t.getHours() + t.getMinutes() / 60, lit = fresh.take(), on = (id) => !prefs.hidden.includes(id), pair = [on("rituals") && rituals(now, lit), on("sanctuary") && sanctuary(now)].filter(Boolean);
  return h("div", { class: "universe" },
    h("div", { class: `dawn ${on("orbit") ? "" : "no-orbit"}` }, morning(now, hour), on("orbit") && orbit(now, hour, lit), h("div", { class: "bank", "aria-hidden": "true", style: flowing() }, h("i"), h("i"))),
    on("timers") && timersPart(now), on("orbit") && dayLedger(now, lit), on("constellation") && constellation(ctx, lit, shape), on("calendar") && calendar(ctx, now), on("moments") && moments(now), pair.length > 0 && h("div", { class: `pairing ${pair.length === 1 ? "alone" : ""}` }, pair), on("focus") && focusSpace(ctx, now), on("journey") && journeyPart(now),
    h("div", { class: "closing" }, h("div", { class: "bank", "aria-hidden": "true" }), h("p", { class: "universe-end" }, h("span", {}, "That is all of it. The rest is yours."), h("a", { href: "#/settings" }, "Choose what appears here"), h("a", { href: "#/today" }, "Open the arrangeable board"))));
}
