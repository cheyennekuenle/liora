// A constellation you can touch. Wide screens read it left to right; narrow ones read it top to bottom.
import { h, s } from "./dom.js";
/**
 * points: [{ x, y, lit, fresh, node, label }] with x and y from 0 to 1. `node` is the star itself, usually a
 * checkbox. Threads join neighbours, bright only where both ends are lit.
 */
export function starMap(points, { label, ordered = true, cls = "" } = {}) {
  const lines = (turned) => s("svg", { class: turned ? "map-tall" : "map-wide", viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" }, points.slice(1).map((p, i) => { const a = points[i], both = a.lit && p.lit, at = (q) => (turned ? `${q.y * 100} ${q.x * 100}` : `${q.x * 100} ${q.y * 100}`);
    return s("path", { class: `map-thread ${both ? "" : "dim"} ${both && (a.fresh || p.fresh) ? "fresh" : ""}`, d: `M${at(a)}L${at(p)}`, "vector-effect": "non-scaling-stroke" }); }));
  return h("div", { class: `star-map ${cls}`, style: { "--count": points.length } }, lines(false), h("div", { class: "map-rail" }, lines(true)),
    h(ordered ? "ol" : "ul", { "aria-label": label }, points.map((p, i) => h("li", { class: `map-star ${p.lit ? "lit" : ""} ${p.fresh ? "fresh" : ""} ${i % 2 ? "below" : "above"}`, style: { "--x": p.x, "--y": p.y } }, p.node, p.label))));
}
