// The stopwatch page, and the controls it shares with My Universe.
import { announce, button, field, h, notice } from "../dom.js"; import { prefs, state } from "../store.js"; import * as watch from "../stopwatch.js"; import { stopclock } from "../time.js"; import { celestial, live } from "../celestial.js"; import { lookDrawer, wearing } from "../looks.js"; import { pageHead, timerTabs } from "./parts.js";

export function watchButtons(size = "", fk = "sw") {
  const on = watch.running(), begun = watch.begun(), act = (fn, said) => () => { fn(); announce(said); };
  const clear = () => { const undo = watch.reset(); notice("Stopwatch reset.", { action: { label: "Undo", run: undo } }); };
  return h("div", { class: "row" }, on ? button("Pause", `gold ${size}`, act(watch.pause, "Stopwatch paused"), { icon: "pause", "data-fk": `${fk}-go`, "aria-label": "Pause stopwatch" }) : button(begun ? "Resume" : "Start", `gold ${size}`, act(watch.start, "Stopwatch running"), { icon: "play", "data-fk": `${fk}-go`, "aria-label": `${begun ? "Resume" : "Start"} stopwatch` }),
    on && size && button("Lap", `line ${size}`, () => { watch.lap(); announce(`Lap ${state.stopwatch.laps.length}`); }, { "data-fk": `${fk}-lap` }), begun && button("Reset", `line ${size}`, clear, { icon: "again", "data-fk": `${fk}-reset`, "aria-label": "Reset stopwatch" }));
}
export function stopwatchView() {
  const w = state.stopwatch, art = celestial(prefs.watchLook.style, { label: "One turn of the sky for every minute" }), time = h("p", { class: "time num", role: "timer", "aria-live": "off" });
  const sky = h("div", { class: "focus-sky", ...wearing(prefs.watchLook.tint) }, art.svg, time), laps = w.laps.map((at, i) => ({ n: i + 1, at, took: at - (w.laps[i - 1] || 0) })).reverse();
  const paint = () => { const ms = watch.reading(); time.textContent = stopclock(ms, true); time.classList.toggle("long", ms >= 36e5); art.set((ms % 6e4) / 6e4); };
  if (watch.running()) live(sky, paint, 80); else paint();
  return h("div", { class: "view" }, pageHead("Stopwatch", watch.running() ? "Still counting, even if you leave this page." : "See how long a thing really takes."), timerTabs("stopwatch"), h("div", { class: "focus" }, sky, h("div", { class: "focus-side" },
    h("div", { class: "panel stack", style: { "--space": "1.4rem" } }, field("What are you timing? (optional)", h("input", { class: "input", type: "text", maxlength: 80, autocomplete: "off", placeholder: "The walk to the harbour", value: w.title, data: { fk: "sw-title" }, on: { input: (e) => watch.rename(e.target.value) } })), watchButtons("large"), lookDrawer("watchLook")),
    laps.length > 0 && h("section", { class: "panel stack" }, h("h2", { class: "sub" }, "Laps"), h("ol", { class: "log", reversed: true }, laps.map((l) => h("li", {}, h("span", {}, `Lap ${l.n}`), h("span", { class: "num" }, stopclock(l.took, true)), h("span", { class: "num quiet" }, stopclock(l.at, true)))))))));
}
