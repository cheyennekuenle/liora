// Today's Orbit: one turn of the ring is one whole day. Priorities circle closest, then tasks, then appointments.
import { h, s, still, uid } from "./dom.js"; import { state } from "./store.js"; import { toggleTask } from "./actions.js"; import { onOrbit, orbitBodies, nextBody, plural, RINGS } from "./model.js"; import { moon } from "./dates.js"; import { litPath } from "./art.js"; import { starCheck } from "./views/parts.js";
const KIND = { priority: "Priority", task: "Task", event: "Appointment" }, SIZE = 640, EDGE = 300; let held = null;
const arc = (r, from, to) => { const a = onOrbit(from, r), b = onOrbit(to, r); return `M${a.x} ${a.y}A${r} ${r} 0 ${to - from > 12 ? 1 : 0} 1 ${b.x} ${b.y}`; };
const glyph = (kind) => s("svg", { viewBox: "-12 -12 24 24", "aria-hidden": "true" }, { priority: () => s("path", { d: "M0-10.500L2.500-2.500 10.500 0 2.500 2.500 0 10.500-2.500 2.500-10.500 0-2.500-2.500z" }), task: () => s("circle", { r: 5.500 }), event: () => s("g", {}, s("circle", { r: 5.500 }), s("ellipse", { class: "planet-ring", rx: 10.500, ry: 3.200, transform: "rotate(-24)" })) }[kind]());
const span = (b) => (b.time ? (b.end ? `${b.time} to ${b.end}` : b.time) : "Any time");

export function orbit(now, hour, lit) {
  const bodies = orbitBodies(state, now), next = nextBody(bodies, hour), g = uid("o"), core = h("div", { class: "orbit-core" }); if (!bodies.some((b) => b.id === held)) held = null;
  const done = bodies.filter((b) => b.done), day = hour >= 6 && hour < 19, here = onOrbit(hour, EDGE), face = litPath(15, moon(now).phase), hand = onOrbit(hour, 104);
  const svg = s("svg", { class: "orbit-rings", viewBox: `${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}`, "aria-hidden": "true" },
    s("defs", {}, s("radialGradient", { id: g }, s("stop", { offset: ".28", "stop-color": "rgb(var(--halo))", "stop-opacity": .85 }), s("stop", { offset: ".55", "stop-color": "rgb(var(--halo))", "stop-opacity": .28 }), s("stop", { offset: "1", "stop-color": "rgb(var(--halo))", "stop-opacity": 0 })),
      s("radialGradient", { id: g + "b", cx: .38, cy: .34, r: .75 }, s("stop", { offset: "0", "stop-color": "var(--orb)" }), s("stop", { offset: "1", "stop-color": "var(--orb-2)" }))),
    s("circle", { r: 290, fill: `url(#${g})`, class: "orbit-glow" }), Object.values(RINGS).map((r, i) => s("circle", { class: `ring ring-${i}`, r, pathLength: 1 })),
    s("circle", { class: "ring edge", r: EDGE, pathLength: 1 }), s("path", { class: "elapsed", d: arc(EDGE, 0, Math.max(.05, hour)) }),
    Array.from({ length: 96 }, (_, i) => { const at = i / 4, major = at % 6 === 0, whole = at % 1 === 0, a = onOrbit(at, EDGE - (major ? 11 : whole ? 7 : 3)), b = onOrbit(at, EDGE); return s("path", { class: "tick", d: `M${a.x} ${a.y}L${b.x} ${b.y}`, opacity: whole ? 1 : .45 }); }),
    [6, 12, 18].map((n) => { const p = onOrbit(n, 237); return s("text", { class: "hour", x: p.x, y: p.y + 5, "text-anchor": "middle" }, `${String(n).padStart(2, "0")}:00`); }),
    done.slice(1).map((b, i) => s("path", { class: `thread ${lit && (b.id === lit || done[i].id === lit) ? "fresh" : ""}`, pathLength: 1, d: `M${done[i].x} ${done[i].y}L${b.x} ${b.y}` })),
    s("path", { class: "hand", d: `M${hand.x} ${hand.y}L${here.x} ${here.y}` }),
    s("g", { transform: `translate(${here.x} ${here.y})` }, s("circle", { r: 34, fill: `url(#${g})` }), day ? s("circle", { r: 15, fill: `url(#${g}b)`, stroke: "var(--gold)" }) : [s("circle", { r: 15, fill: "var(--umbra)" }), s("path", { d: face.d, fill: `url(#${g}b)`, transform: face.flip ? "scale(-1 1)" : null }), s("circle", { r: 15, fill: "none", stroke: "var(--gold)" })]));

  const buttons = new Map();
  const show = (b) => { for (const [id, el] of buttons) el.classList.toggle("shown", id === b?.id);
    core.replaceChildren(...(b ? [h("p", { class: "core-when num" }, b === next ? `Next, ${span(b).toLowerCase()}` : span(b)), h("p", { class: `core-title ${b.title.length > 26 ? "long" : ""}` }, b.title), b.kind === "event" ? h("p", { class: "core-kind" }, b.place || "Appointment") : h("label", { class: "core-check" }, starCheck({ id: b.id, fk: `core-${b.id}`, checked: b.done, fresh: lit === b.id, label: `${b.done ? "Lit" : "Light"}: ${b.title}`, onchange: () => { held = null; toggleTask(b.id); } }), h("span", { "aria-hidden": "true" }, b.done ? "Lit" : "Light it"))]
      : bodies.length ? [h("p", { class: "core-title" }, "All in alignment"), h("p", { class: "core-kind" }, "Nothing more is asked of today.")] : [h("p", { class: "core-title" }, "An open sky"), h("p", { class: "core-kind" }, "Capture one thing and it begins to circle.")])); };
  const rest = () => show(bodies.find((b) => b.id === held) || next);
  const start = bodies.find((b) => b.id === held) || next || bodies[0], move = (e, i) => { const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!step) return; e.preventDefault(); const to = buttons.get(bodies[(i + step + bodies.length) % bodies.length].id); for (const el of buttons.values()) el.tabIndex = -1; to.tabIndex = 0; to.focus(); };
  const layers = Object.keys(RINGS).map((kind, k) => h("div", { class: `orbit-layer layer-${k}` }, bodies.map((b, i) => { if (b.kind !== kind) return null;
    const el = h("button", { type: "button", class: `body ${b.kind} ${b.done ? "done" : ""} ${lit === b.id ? "fresh" : ""}`, tabindex: b === start ? "0" : "-1", style: { left: `${50 + b.x / SIZE * 100}%`, top: `${50 + b.y / SIZE * 100}%` }, "aria-label": `${KIND[b.kind]}: ${b.title}, ${span(b).toLowerCase()}${b.done ? ", lit" : ""}`, data: { fk: `body-${b.id}` },
      on: { click: () => { held = b.id; rest(); }, keydown: (e) => move(e, i), focus: () => { held = b.id; show(b); }, pointerenter: (e) => { if (e.pointerType === "mouse") show(b); }, pointerleave: (e) => { if (e.pointerType === "mouse") rest(); } } }, glyph(b.kind)); buttons.set(b.id, el); return el; })));
  rest();
  return h("div", { class: `orbit ${still() ? "" : "moves"}` }, svg, h("div", { class: "orbit-field", role: "group", "aria-label": `Your day as an orbit. ${plural(bodies.length, "body", "bodies")}, ${done.length} lit. Use the arrow keys to move between them.` }, layers), core);
}
export const orbitKey = () => h("ul", { class: "orbit-key" }, [["priority", "Priorities"], ["task", "Tasks"], ["event", "Appointments"]].map(([k, n]) => h("li", {}, h("span", { class: `body ${k}` }, glyph(k)), n)));
