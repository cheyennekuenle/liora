// Four ways to draw time: a moon that fills, an eclipse, an orbit, a constellation.
// Each returns { svg, set(p) } with p from 0 to 1, so any timer can wear any of them.
import { s, uid } from "./dom.js"; import { eclipse, litPath } from "./art.js"; import { styleOf } from "./time.js";

const FIGURE = [[-128, 74], [-84, 10], [-30, 44], [6, -26], [58, -84], [96, -18], [126, 62]];
const R = 176, ROUND = 2 * Math.PI * R;
const point = (r, turn) => { const a = turn * 2 * Math.PI - Math.PI / 2; return [r * Math.cos(a), r * Math.sin(a)]; };

/** `small` draws heavier lines, for a glyph about 50 pixels across. */
export function celestial(style, { label = null, small = false } = {}) {
  style = styleOf(style); if (style === "eclipse" && !small) return eclipse(label);
  const g = uid("c"), w = small ? 7 : 1, line = (r, o = .7) => s("circle", { r, fill: "none", stroke: "var(--gold)", "stroke-width": w, opacity: o });
  const svg = s("svg", { class: small ? "cel" : "eclipse", viewBox: "-200 -200 400 400", ...(label ? { role: "img", "aria-label": label } : { "aria-hidden": "true" }) },
    s("defs", {}, s("radialGradient", { id: g }, s("stop", { offset: "0", "stop-color": "var(--orb)" }), s("stop", { offset: "1", "stop-color": "var(--orb-2)" }))));
  const ring = s("circle", { r: R, fill: "none", stroke: "var(--star)", "stroke-width": small ? 14 : 3, "stroke-linecap": "round", transform: "rotate(-90)" });
  const trace = (p) => { ring.setAttribute("stroke-dasharray", `${p * ROUND} ${ROUND}`); ring.setAttribute("opacity", p > 0 ? 1 : 0); };
  let draw;
  if (style === "moon") {
    const lit = s("path", { fill: `url(#${g})` }), r = small ? 126 : 112;
    svg.append(line(R), ring, s("circle", { r, fill: "var(--umbra)" }), lit, s("circle", { r, fill: "none", stroke: "var(--gold)", "stroke-width": w }));
    draw = (p) => { trace(p); lit.setAttribute("d", litPath(r, Math.max(.02, p) * .5).d); };
  } else if (style === "eclipse") {
    const disc = s("circle", { r: 104, fill: "var(--umbra)" });
    svg.append(line(R), ring, s("circle", { r: 106, fill: `url(#${g})`, stroke: "var(--gold)", "stroke-width": w }), disc);
    draw = (p) => { trace(p); disc.setAttribute("cx", (1 - p) * 92); disc.setAttribute("cy", (1 - p) * -64); };
  } else if (style === "orbit") {
    const planet = s("g", {}, s("circle", { r: small ? 38 : 17, fill: "var(--star)" }), !small && s("ellipse", { rx: 30, ry: 8, fill: "none", stroke: "var(--star)", "stroke-width": 2, transform: "rotate(-24)" })), mid = s("circle", { r: small ? 20 : 8, fill: "var(--gold)" }), near = s("circle", { r: 5, fill: "var(--star)" });
    svg.append(line(R), line(small ? 100 : 122), !small && line(76, .5), ring, s("circle", { r: small ? 52 : 40, fill: `url(#${g})`, stroke: "var(--gold)", "stroke-width": w }), mid, planet); if (!small) svg.append(near);
    const put = (el, r, turn) => { const [x, y] = point(r, turn); el.setAttribute("transform", `translate(${x} ${y})`); };
    draw = (p) => { trace(p); put(planet, R, p); put(mid, small ? 100 : 122, .62 - p); put(near, 76, .3 + 2 * p); };
  } else {
    const at = FIGURE.map(([x, y]) => [x * (small ? 1.2 : .95), y * (small ? 1.2 : .95)]), threads = at.slice(1).map(([x, y], i) => s("path", { d: `M${at[i][0]} ${at[i][1]}L${x} ${y}`, stroke: "var(--star)", "stroke-width": small ? 8 : 1.6 }));
    const stars = at.map(([x, y]) => s("circle", { cx: x, cy: y, r: small ? 19 : 8, stroke: "var(--star)", "stroke-width": small ? 8 : 1.6 })), halos = at.map(([x, y]) => s("circle", { cx: x, cy: y, r: 22, fill: "var(--star)" }));
    svg.append(...(small ? [] : [line(R), ring]), ...threads, ...(small ? [] : halos), ...stars);
    draw = (p) => { trace(p); const n = Math.floor(p * at.length + 1e-6); stars.forEach((el, i) => el.setAttribute("fill", i < n ? "var(--star)" : "var(--panel)")); halos.forEach((el, i) => el.setAttribute("opacity", i < n ? .24 : 0)); threads.forEach((el, i) => el.setAttribute("opacity", i < n - 1 ? .95 : .22)); };
  }
  const set = (p) => draw(Math.max(0, Math.min(1, p))); set(0); return { svg, set };
}
/** Repaints while its element is on the page, and stops by itself once it is gone. */
export function live(node, paint, every = 250) { const id = setInterval(() => (node.isConnected ? paint() : clearInterval(id)), every); paint(); return node; }
