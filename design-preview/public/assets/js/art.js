// Drawn elements: the day arc, moons, constellations and the focus eclipse. All SVG, all theme-aware.
import { h, s, uid } from "./dom.js";
import { constellation, DAY_END, DAY_START, placeDay, plural } from "./model.js";
import { hourOf, moon as moonOf } from "./dates.js";

/** The lit part of a moon of radius r. phase: 0 new, 0.5 full, 1 new again. */
export function litPath(r, phase) {
  const p = phase > .5 ? 1 - phase : phase, k = Math.cos(2 * Math.PI * p), f = (n) => Math.round(n * 1000) / 1000;
  const d = `M0 ${-r}A${r} ${r} 0 0 1 0 ${r}A${f(Math.abs(k) * r)} ${r} 0 0 ${k > 0 ? 0 : 1} 0 ${-r}Z`;
  return { d, flip: phase > .5 };
}
export function moonGlyph(phase, size = 22, cls = "moon") {
  const { d, flip } = litPath(10, phase);
  return s("svg", { viewBox: "-12 -12 24 24", width: size, height: size, class: cls, "aria-hidden": "true" },
    s("circle", { r: 10, fill: "var(--umbra)", opacity: .78 }), s("path", { d, fill: "var(--orb-2)", transform: flip ? "scale(-1 1)" : null }), s("circle", { r: 10, fill: "none", stroke: "var(--gold)", "stroke-width": 1 }));
}

/** Dots joined in order. Threads appear only between neighbours that are both lit. */
export function constellationArt(id, steps, { w = 420, h: hh = 230, fresh = null, label = null, labels = false } = {}) {
  const pts = constellation(id, steps.length).map((p) => ({ x: p.x * w, y: p.y * hh }));
  const freshAt = steps.findIndex((x) => x.id === fresh);
  const svg = s("svg", { class: "stars", viewBox: `0 0 ${w} ${hh}`, ...(label ? { role: "img", "aria-label": label } : { "aria-hidden": "true" }) });
  pts.slice(1).forEach((p, i) => { const both = steps[i].done && steps[i + 1].done, isFresh = both && (freshAt === i || freshAt === i + 1);
    svg.append(s("path", { class: `thread ${both ? "" : "dim"} ${isFresh ? "fresh" : ""}`, d: `M${pts[i].x} ${pts[i].y}L${p.x} ${p.y}`, pathLength: isFresh ? 1 : null })); });
  pts.forEach((p, i) => { const lit = steps[i].done, f = i === freshAt ? "fresh" : "";
    if (lit) svg.append(s("circle", { class: `halo ${f}`, cx: p.x, cy: p.y, r: 11 }));
    svg.append(s("circle", { class: `${lit ? "lit" : "unlit"} ${f}`, cx: p.x, cy: p.y, r: lit ? 4.6 : 4.2 }));
    if (labels) svg.append(s("text", { x: p.x, y: p.y + (i % 2 ? 26 : -17), "text-anchor": "middle", fill: "var(--ink-2)", "font-size": 13 }, String(i + 1))); });
  return svg;
}

const hourLabel = (n) => `${String(n % 24).padStart(2, "0")}:00`;
/**
 * The day as a sky. The sun or moon stands at the present hour; tasks are stars along its path
 * and join into a constellation as they are finished. Redraws in real pixels when resized.
 */
export function dayArc(tasks, { hour, iso, fresh = null, height = 300 } = {}) {
  const holder = h("div", { class: "day-arc" });
  let last = 0;
  function draw(w) {
    if (!w || Math.abs(w - last) < 2) return; const first = last === 0; last = w;
  const places = new Map(placeDay(tasks).map((p) => [p.id, p]));
  const ordered = [...tasks].sort((a, b) => places.get(a.id).hour - places.get(b.id).hour);
  const lit = tasks.filter((t) => t.done).length, next = ordered.find((t) => !t.done && (!t.time || hourOf(t.time) >= hour)) || ordered.find((t) => !t.done);
  const label = tasks.length ? `Your day as a constellation: ${lit} of ${plural(tasks.length, "star")} lit.${next ? ` Next: ${next.title}${next.time ? " at " + next.time : ""}.` : " Every star is joined."}` : "Your day as an open sky, with no stars yet.";
    const narrow = w < 620, H = narrow ? Math.min(height, 250) : height, pad = narrow ? 26 : 60, base = H - 34, rx = w / 2 - pad, ry = H - (narrow ? 112 : 104), cx = w / 2;
    const at = (hr, lift = 0) => { const t = (Math.max(DAY_START, Math.min(DAY_END, hr)) - DAY_START) / (DAY_END - DAY_START), a = Math.PI * (1 - t), k = 1 + lift; return { x: cx + rx * Math.cos(a) * (1 + lift * .12), y: base - ry * Math.sin(a) * k - lift * 14 }; };
    const g = uid("g"), day = hour >= 6 && hour < 19, up = hour >= DAY_START, body = at(up ? hour : DAY_START + .4), R = narrow ? 19 : 27, phase = moonOf(iso).phase, moonLit = litPath(R, Math.max(.05, Math.min(.95, phase)));
    const svg = s("svg", { class: "stars", width: w, height: H, viewBox: `0 0 ${w} ${H}`, role: "img", "aria-label": label },
      s("defs", {}, s("radialGradient", { id: g }, s("stop", { offset: "0", "stop-color": "rgb(var(--halo))", "stop-opacity": .95 }), s("stop", { offset: ".35", "stop-color": "rgb(var(--halo))", "stop-opacity": .4 }), s("stop", { offset: "1", "stop-color": "rgb(var(--halo))", "stop-opacity": 0 })),
        s("radialGradient", { id: g + "b", cx: .38, cy: .34, r: .75 }, s("stop", { offset: "0", "stop-color": "var(--orb)" }), s("stop", { offset: "1", "stop-color": "var(--orb-2)" }))),
      s("path", { d: `M${cx - rx} ${base}A${rx} ${ry} 0 0 1 ${cx + rx} ${base}`, fill: "none", stroke: "var(--gold)", "stroke-width": 1.2 }),
      s("path", { d: `M${cx - rx - pad * .6} ${base}H${cx + rx + pad * .6}`, stroke: "var(--sky-ink-2)", "stroke-width": .8, opacity: .5 }));
    const pos = ordered.map((t) => { const p = places.get(t.id); let q = at(p.hour, p.lift * (narrow ? .16 : .2)); const dx = q.x - body.x, dy = q.y - body.y, d = Math.hypot(dx, dy), min = R + 15; if (d < min) q = { x: q.x, y: body.y + (dy > 0 ? 1 : -1) * min }; return q; });
    for (let hr = DAY_START; hr <= DAY_END; hr++) { const p = at(hr), major = [6, 12, 18, 24].includes(hr) || (!narrow && hr % 3 === 0); svg.append(s("circle", { cx: p.x, cy: p.y, r: major ? 2 : 1, fill: "var(--gold)" }));
      if (major && hr !== 6 && hr !== 24 && Math.abs(p.x - body.x) > R + 24 && !pos.some((q) => Math.abs(q.x - p.x) < 30 && Math.abs(q.y - p.y - 18) < 17)) { const a = Math.atan2(p.y - base, p.x - cx); svg.append(s("text", { class: "hour", x: p.x - Math.cos(a) * 4, y: p.y + 22, "text-anchor": "middle" }, hourLabel(hr))); } }
    svg.append(s("text", { class: "hour", x: cx - rx, y: base + 22, "text-anchor": narrow ? "start" : "middle" }, hourLabel(DAY_START)), s("text", { class: "hour", x: cx + rx, y: base + 22, "text-anchor": narrow ? "end" : "middle" }, "24:00"));
    svg.append(s("circle", { cx: body.x, cy: body.y, r: R * 3.6, fill: `url(#${g})`, class: "glow" }));
    svg.append(day ? s("circle", { cx: body.x, cy: body.y, r: R, fill: `url(#${g}b)`, stroke: "var(--gold)", "stroke-width": .8 })
      : s("g", { transform: `translate(${body.x} ${body.y})` }, s("circle", { r: R, fill: "var(--umbra)" }), s("path", { d: moonLit.d, fill: `url(#${g}b)`, transform: moonLit.flip ? "scale(-1 1)" : null }), s("circle", { r: R, fill: "none", stroke: "var(--gold)", "stroke-width": .8 })));
    const chain = ordered.map((t, i) => ({ t, p: pos[i] })).filter((x) => x.t.done);
    chain.slice(1).forEach((c, i) => { const f = !!fresh && first && (c.t.id === fresh || chain[i].t.id === fresh); svg.append(s("path", { class: `thread ${f ? "fresh" : ""}`, pathLength: f ? 1 : null, d: `M${chain[i].p.x} ${chain[i].p.y}L${c.p.x} ${c.p.y}` })); });
    ordered.forEach((t, i) => { const p = pos[i], f = t.id === fresh && first ? "fresh" : "";
      if (t.done) svg.append(s("circle", { class: `halo ${f}`, cx: p.x, cy: p.y, r: 13 }), s("circle", { class: `lit ${f}`, cx: p.x, cy: p.y, r: 5 }));
      else svg.append(s("circle", { class: "unlit", cx: p.x, cy: p.y, r: 5 }));
      if (t === next && !narrow) { const inside = places.get(t.id).lift < 0, side = p.x > w / 2 ? -1 : 1;
        svg.append(s("text", { class: "star-name", x: p.x + (inside ? side * 16 : 0), y: p.y + (inside ? 7 : -15), "text-anchor": inside ? (side < 0 ? "end" : "start") : "middle" }, t.title)); } });
    holder.replaceChildren(svg);
  }
  const watch = new ResizeObserver(([e]) => { if (!holder.isConnected && last) return watch.disconnect(); draw(e.contentRect.width); });
  watch.observe(holder);
  holder.change = (patch) => { ({ tasks, hour, fresh } = { tasks, hour, fresh: null, ...patch }); const w = last; last = 0; draw(w); };
  return holder;
}

/** Liora's promise as a drawing: bodies on separate orbits glide until they share one line. */
export function alignment() {
  const g = uid("a"), orbits = [[96, 9, "var(--gold)", 205], [168, 21, `url(#${g}b)`, -128], [250, 13, "var(--umbra)", 96], [338, 30, "moon", -74], [430, 8, "var(--gold)", 58]], tilt = -34;
  const body = ([r, size, fill]) => { if (fill !== "moon") return s("circle", { cx: r, r: size, fill, stroke: "var(--gold)", "stroke-width": 1 }); const m = litPath(size, .19); return s("g", { transform: `translate(${r} 0) rotate(${-tilt})` }, s("circle", { r: size, fill: "var(--umbra)" }), s("path", { d: m.d, fill: `url(#${g}b)` }), s("circle", { r: size, fill: "none", stroke: "var(--gold)" })); };
  return s("svg", { class: "alignment", viewBox: "-470 -470 940 940", "aria-hidden": "true" },
    s("defs", {}, s("radialGradient", { id: g }, s("stop", { offset: "0", "stop-color": "rgb(var(--halo))", "stop-opacity": .95 }), s("stop", { offset: "1", "stop-color": "rgb(var(--halo))", "stop-opacity": 0 })), s("radialGradient", { id: g + "b", cx: .38, cy: .34, r: .75 }, s("stop", { offset: "0", "stop-color": "var(--orb)" }), s("stop", { offset: "1", "stop-color": "var(--orb-2)" }))),
    orbits.map(([r], i) => s("circle", { class: "orbit-line", r, fill: "none", stroke: "var(--gold)", "stroke-width": i === 3 ? 1.3 : .9 })), Array.from({ length: 72 }, (_, i) => s("path", { d: `M452 0H${i % 6 ? 458 : 466}`, stroke: "var(--gold)", "stroke-width": 1, transform: `rotate(${i * 5})` })),
    s("circle", { r: 170, fill: `url(#${g})` }), s("g", { transform: `rotate(${tilt})` }, s("path", { class: "axis", d: "M-452 0H452", stroke: "var(--gold)", "stroke-width": 1.2, pathLength: 1 }), orbits.map((o) => s("g", { class: "orbiter", style: { "--from": `${o[3]}deg` } }, body(o)))), s("circle", { r: 47, fill: `url(#${g}b)`, stroke: "var(--gold)" }));
}

/** Focus as an eclipse: the moon crosses until, at the end, both bodies align. */
export function eclipse(label) {
  const g = uid("e"), moonDisc = s("circle", { r: 77, fill: "var(--umbra)" }), corona = s("circle", { r: 190, fill: `url(#${g})` }), ringLength = 2 * Math.PI * 176;
  const ring = s("circle", { r: 176, fill: "none", stroke: "var(--star)", "stroke-width": 3, "stroke-linecap": "round", transform: "rotate(-90)", "stroke-dasharray": `0 ${ringLength}` });
  const svg = s("svg", { class: "eclipse", viewBox: "-200 -200 400 400", role: "img", "aria-label": label },
    s("defs", {}, s("radialGradient", { id: g }, s("stop", { offset: ".36", "stop-color": "rgb(var(--halo))", "stop-opacity": 1 }), s("stop", { offset: ".6", "stop-color": "rgb(var(--halo))", "stop-opacity": .42 }), s("stop", { offset: "1", "stop-color": "rgb(var(--halo))", "stop-opacity": 0 })),
      s("radialGradient", { id: g + "s", cx: .4, cy: .35, r: .8 }, s("stop", { offset: "0", "stop-color": "var(--orb)" }), s("stop", { offset: "1", "stop-color": "var(--orb-2)" }))),
    corona, s("circle", { r: 176, fill: "none", stroke: "var(--gold)", "stroke-width": 1, opacity: .7 }), ring, s("circle", { r: 76, fill: `url(#${g}s)`, stroke: "var(--gold)", "stroke-width": .8 }), moonDisc);
  const set = (p) => { const k = Math.max(0, Math.min(1, p)); moonDisc.setAttribute("cx", (1 - k) * 76); moonDisc.setAttribute("cy", (1 - k) * -52); corona.setAttribute("opacity", .35 + k * .65); ring.setAttribute("stroke-dasharray", `${k * ringLength} ${ringLength}`); ring.setAttribute("opacity", k > 0 ? 1 : 0); };
  set(0); return { svg, set };
}

/** Quiet scenes for empty states. */
export function scene(kind) {
  const line = { stroke: "var(--gold)", "stroke-width": 1.3, fill: "none" }, dots = (...list) => list.map(([x, y, r = 3.2]) => s("circle", { cx: x, cy: y, r, fill: "var(--panel)", stroke: "var(--edge)", "stroke-width": 1.3 }));
  const parts = {
    sky: [s("path", { ...line, d: "M20 128A110 104 0 0 1 240 128" }), s("path", { d: "M6 128H254", stroke: "var(--edge)", "stroke-width": .8 }), s("circle", { cx: 130, cy: 24, r: 17, fill: "var(--orb-2)", stroke: "var(--gold)" }), dots([58, 78], [88, 50], [178, 62], [208, 92])],
    page: [s("path", { ...line, d: "M74 26h84a14 14 0 0 1 14 14v92H88a14 14 0 0 1-14-14z" }), s("path", { ...line, d: "M92 54h60M92 70h60M92 86h38", opacity: .6 }), s("circle", { cx: 198, cy: 38, r: 13, fill: "var(--orb-2)", stroke: "var(--gold)" }), dots([44, 58], [214, 92], [40, 108])],
    arch: [s("path", { ...line, d: "M88 134V68a42 42 0 0 1 84 0v66z" }), s("path", { ...line, d: "M98 134V70a32 32 0 0 1 64 0v64", opacity: .55 }), s("circle", { cx: 130, cy: 74, r: 13, fill: "var(--orb-2)", stroke: "var(--gold)" }), dots([52, 60], [210, 52], [216, 104])],
    path: [s("path", { ...line, "stroke-dasharray": "1 7", "stroke-linecap": "round", "stroke-width": 2, d: "M26 112L72 62L118 88L170 38L230 58" }), dots([26, 112, 5], [72, 62, 5], [118, 88, 5], [170, 38, 5], [230, 58, 5])],
    lost: [s("circle", { ...line, cx: 130, cy: 76, r: 48 }), s("path", { ...line, d: "M66 128L194 24", "stroke-dasharray": "5 6" }), s("circle", { cx: 130, cy: 76, r: 12, fill: "var(--orb-2)", stroke: "var(--gold)" }), dots([186, 88, 7], [70, 60, 5])]
  };
  return s("svg", { class: "scene", viewBox: "0 0 260 142", "aria-hidden": "true" }, parts[kind]);
}
