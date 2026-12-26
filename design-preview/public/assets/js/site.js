// Public pages: fills the living parts of otherwise static HTML.
import { $, h, mark, still } from "./dom.js"; import { applyLook, themePicker, themeName } from "./themes.js"; import { prefs, setPrefs } from "./store.js"; import { alignment, constellationArt, eclipse, moonGlyph } from "./art.js"; import { demoDay } from "./demo-day.js"; import { sampleState } from "./demo.js"; import { countdownArch } from "./views/parts.js"; import { dayNumber, monthGrid, monthYear, moon, today, weekdayShort } from "./dates.js"; import { announce } from "./dom.js";
applyLook(); for (const el of document.querySelectorAll(".mark")) el.prepend(mark());
const put = (id, make) => { const el = $(`#${id}`); if (el) el.replaceChildren(make()); }, sample = sampleState(), now = today();
put("alignment", alignment); put("demo", demoDay);
put("show-goal", () => constellationArt("g-show", sample.goals[0].steps, { w: 620, h: 330, label: "Example goal with four of seven stars lit" }));
put("show-windows", () => h("div", { class: "show-arches" }, ["c-anniv", "c-lake", "c-show"].map((id) => countdownArch(sample.countdowns.find((c) => c.id === id), now))));
put("show-month", () => h("div", {}, h("p", { class: "display show-month-name" }, monthYear(now)), h("div", { class: "moon-month", role: "img", "aria-label": `The moon on each day of ${monthYear(now)}` }, weekdays(), monthGrid(now).flat().map((d) => h("span", { class: `${d.slice(0, 7) !== now.slice(0, 7) ? "out" : ""} ${d === now ? "is-now" : ""}` }, moonGlyph(moon(d).phase, 26), h("span", { class: "num" }, String(dayNumber(d))))))));
function weekdays() { return monthGrid(now)[0].map((d) => h("span", { class: "wd" }, weekdayShort(d)[0])); }
const sun = $("#show-focus"); if (sun) { const e = eclipse("The moon passing across the sun, as a focus session does"); sun.replaceChildren(e.svg); e.set(.55);
  if (!still()) { let due = false; const move = () => { due = false; const r = sun.getBoundingClientRect(), p = (innerHeight * .95 - r.top) / (innerHeight * .75); e.set(p); }; addEventListener("scroll", () => { if (!due) { due = true; requestAnimationFrame(move); } }, { passive: true }); move(); } }
put("skies", () => themePicker("site-sky", (t) => { setPrefs({ theme: t }); applyLook(); announce(`${themeName(t)} sky`); }, { value: prefs.theme, hidden: true }));
const billing = document.querySelectorAll("[name=billing]"); for (const b of billing) b.addEventListener("change", () => { for (const el of document.querySelectorAll("[data-monthly]")) el.textContent = el.dataset[b.value]; announce(`Showing ${b.value} prices`); });
