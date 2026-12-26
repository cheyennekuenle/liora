// Counting Down: the countdowns chosen for My Universe, with focus and the stopwatch in reach.
import { announce, button, h } from "../dom.js"; import { state } from "../store.js"; import { clock, upcomingCountdowns } from "../model.js"; import { chosen, occasionName, partName, stopclock } from "../time.js"; import { live } from "../celestial.js"; import { countdownSky } from "../countdown-window.js"; import { openEditor } from "../editors.js"; import * as focus from "../focus-timer.js"; import * as watch from "../stopwatch.js"; import { watchButtons } from "./stopwatch.js"; import { whenLine } from "./countdowns.js"; import { sampleTag } from "../about.js";

const hand = (id, title, to, time, note, acts) => h("section", { class: "clock-row", "aria-labelledby": id }, h("div", {}, h("h3", { id }, h("a", { href: `#/${to}` }, title)), h("p", { class: "hint" }, note)), time, acts);
function focusHand() {
  const a = state.focus.active, paused = a && a.pausedWith !== null, time = h("p", { class: "hand-time num", role: "timer", "aria-live": "off" }); live(time, () => { time.textContent = clock(state.focus.active ? focus.remaining() : 25 * 60); });
  const acts = h("div", { class: "row" }, !a ? button("Start", "gold", () => { focus.start(25, "Quiet focus"); announce("Session begun: 25 minutes."); }, { icon: "play", "data-fk": "th-go", "aria-label": "Start 25 minutes of focus" }) : paused ? button(focus.waiting(a) ? "Begin" : "Resume", "gold", focus.resume, { icon: "play", "data-fk": "th-go", "aria-label": "Resume focus" }) : button("Pause", "gold", focus.pause, { icon: "pause", "data-fk": "th-go", "aria-label": "Pause focus" }),
    a ? !focus.waiting(a) && button("Reset", "line", focus.reset, { icon: "again", "data-fk": "th-reset", "aria-label": "Reset focus" }) : h("a", { class: "btn line", href: "#/focus?kind=cycle" }, "Pomodoro"));
  return hand("u-th-f", "Focus", "focus", time, a ? `${a.plan ? `${partName(a)}, round ${a.round} of ${a.plan.rounds}: ` : ""}${a.title}${paused ? " (paused)" : ""}` : "Twenty-five quiet minutes", acts);
}
function watchHand() {
  const time = h("p", { class: "hand-time num", role: "timer", "aria-live": "off" }); live(time, () => { time.textContent = stopclock(watch.reading()); });
  return hand("u-th-s", "Stopwatch", "stopwatch", time, state.stopwatch.title || (watch.running() ? "Counting" : watch.begun() ? "Paused" : "How long does it really take?"), watchButtons("", "th-sw"));
}
export function timersPart(now) {
  const ahead = upcomingCountdowns(state.countdowns, now), { list, picked } = chosen(ahead);
  const foot = (c) => h("p", { class: "count-foot" }, h("span", {}, [occasionName(c), whenLine(c)].filter(Boolean).join(", ")), h("button", { type: "button", class: "linkish", "aria-label": `Edit ${c.title}`, data: { fk: `th-cd-${c.id}` }, on: { click: () => openEditor("countdown", c) } }, "Edit"));
  return h("section", { class: "part time-part", "aria-labelledby": "u-time" }, h("header", { class: "part-head" }, h("div", {}, h("h2", { id: "u-time" }, "Counting Down"), ahead.length > 0 && !picked && h("p", { class: "lead" }, "Your nearest day. Choose which ones appear here on the Countdowns page.")), h("div", { class: "part-links" }, sampleTag(), h("a", { class: "more", href: "#/countdowns" }, ahead.length ? "Choose countdowns" : "Open Countdowns"), button("New", "plain", () => openEditor("countdown", null, { pinned: true }), { icon: "plus", "aria-label": "New countdown for My Universe", "data-fk": "th-new" }))),
    list.length ? h("ul", { class: `count-skies n-${Math.min(3, list.length)}` }, list.map((c, i) => countdownSky(c, now, { lead: i === 0, foot: foot(c) }))) : h("div", { class: "blank" }, h("p", {}, "Birthdays, holidays, deadlines, a book you are waiting for."), button("Add a countdown", "line", () => openEditor("countdown", null, { pinned: true }), { icon: "plus" })),
    h("div", { class: "hands" }, focusHand(), watchHand()));
}
