// A countdown drawn two ways: an arched window, and a wide sky for the top of My Universe.
import { h } from "./dom.js"; import { moonGlyph } from "./art.js"; import { celestial, live } from "./celestial.js"; import { wearing } from "./looks.js"; import { waitPhase, plural } from "./model.js"; import { daysBetween } from "./dates.js"; import { countdownParts, hms, styleOf } from "./time.js";

const glyph = (c, now, big) => { if (styleOf(c.style) === "moon") return moonGlyph(waitPhase(c, now), big ? 46 : 34); const art = celestial(c.style, { small: true }); art.set(waitPhase(c, now) * 2); art.svg.classList.add("moon"); return art.svg; };
const dress = (c) => ({ "data-theme": c.sky, ...wearing(c.tint, c.sky) });

export function countdownArch(c, now, { big = false, level = "h3" } = {}) {
  const n = daysBetween(now, c.date), days = h("p", { class: "days num" }), unit = h("p", { class: "unit" }), rest = c.time && h("p", { class: "rest num" });
  const node = h("div", { class: `arch window ${big ? "big" : ""}`, ...dress(c) }, glyph(c, now, big), days, unit, rest, h(level, {}, c.title));
  if (!c.time || n < 0) { days.textContent = n === 0 ? "Today" : String(Math.abs(n)); unit.textContent = n === 0 ? "it is here" : n > 0 ? (n === 1 ? "day to go" : "days to go") : (n === -1 ? "day ago" : "days ago"); if (rest) rest.hidden = true; return node; }
  return live(node, () => {
    const p = countdownParts(c), close = !p.arrived && p.days === 0; days.classList.toggle("close", close); rest.hidden = p.arrived || close;
    days.textContent = p.arrived ? "Today" : close ? hms(p) : String(p.days); unit.textContent = p.arrived ? "it is here" : close ? "until it begins" : plural(p.days, "day").replace(/^\d+ /, ""); if (!rest.hidden) rest.textContent = hms(p);
  });
}

/** Days, hours, minutes and seconds in a row. A day without a time is counted in days alone. */
function figures(c, now) {
  const cell = (label) => { const v = h("span", { class: "fig" }), l = h("span", { class: "fig-unit" }, label); return { v, l, node: h("span", { class: "fig-cell" }, v, l) }; };
  const [d, hr, m, s] = ["days", "hours", "min", "sec"].map(cell), row = h("p", { class: "figures num", role: "timer", "aria-live": "off" }, c.time ? [d, hr, m, s].map((x) => x.node) : d.node);
  if (!c.time) { const n = daysBetween(now, c.date); d.v.textContent = n === 0 ? "Today" : String(n); d.l.textContent = n === 0 ? "it is here" : n === 1 ? "day" : "days"; return row; }
  return live(row, () => { const p = countdownParts(c); for (const x of [hr, m, s]) x.node.hidden = p.arrived; d.v.textContent = p.arrived ? "Now" : String(p.days); d.l.textContent = p.arrived ? "it is here" : p.days === 1 ? "day" : "days"; [[hr, p.h], [m, p.m], [s, p.s]].forEach(([x, n]) => { x.v.textContent = String(n).padStart(2, "0"); }); });
}
export function countdownSky(c, now, { lead = false, foot } = {}) {
  const art = celestial(c.style, { small: !lead }); art.set(waitPhase(c, now) * 2); art.svg.setAttribute("aria-hidden", "true"); art.svg.removeAttribute("role"); art.svg.removeAttribute("aria-label"); art.svg.setAttribute("class", "sky-art");
  return h("li", { class: `count-sky ${lead ? "lead-sky" : ""}`, ...dress(c) }, h("div", { class: "count-words" }, h("h3", {}, c.title), figures(c, now), foot), art.svg);
}
