// A brief fall of light, then a card. Optional, never blocks the page, silent under reduced motion.
import { $, announce, button, h, still } from "./dom.js";
import { constellationArt } from "./art.js";
import { prefs } from "./store.js";

export function lightfall(canvas, ms = 2600) {
  const c = canvas.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight, css = getComputedStyle(document.documentElement);
  canvas.width = W * dpr; canvas.height = H * dpr; c.scale(dpr, dpr);
  const tones = ["--star", "--gold", "--fill"].map((n) => css.getPropertyValue(n).trim());
  const motes = Array.from({ length: Math.min(90, Math.round(W / 14)) }, () => ({ x: Math.random() * W, y: -Math.random() * H * .5, r: .8 + Math.random() * 2.4, v: .16 + Math.random() * .3, sway: Math.random() * 6.3, tone: tones[Math.floor(Math.random() * 3)] }));
  const t0 = performance.now(); let before = t0;
  (function frame(t) {
    const age = t - t0, dt = Math.min(40, t - before); before = t; c.clearRect(0, 0, W, H); if (age > ms || !canvas.isConnected) return canvas.remove();
    for (const m of motes) { m.y += m.v * dt; m.sway += dt * .002; const x = m.x + Math.sin(m.sway) * 16; c.globalAlpha = Math.min(1, age / 300) * Math.min(1, (ms - age) / 900) * .85; c.fillStyle = m.tone; c.beginPath(); c.arc(x, m.y, m.r, 0, 7); c.fill(); }
    requestAnimationFrame(frame);
  })(t0);
}
export function celebrate({ title, text, id, steps, action }) {
  if (!prefs.celebrate) return announce(`${title} ${text}`);
  $(".moment")?.remove(); $("#notices")?.replaceChildren();
  const close = () => { clearTimeout(timer); const back = node.contains(document.activeElement); node.remove(); if (back) $("h1")?.focus({ preventScroll: true }); };
  const node = h("div", { class: "moment", on: { keydown: (e) => { if (e.key === "Escape") close(); } } }, !still() && h("canvas", { "aria-hidden": "true" }),
    h("section", { class: "moment-card", "aria-label": "Achievement" }, constellationArt(id, steps.map((x) => ({ ...x, done: true })), { w: 320, h: 200 }), h("h2", { style: { "font-size": "var(--step-3)" } }, title), h("p", { class: "quiet" }, text),
      h("div", { class: "row", style: { "justify-content": "center" } }, action && button(action.label, "line", () => { close(); action.run(); }), button("Continue", "gold", close))));
  document.body.append(node); const canvas = $("canvas", node); if (canvas) lightfall(canvas);
  let timer = setTimeout(close, 12000); for (const e of ["mouseenter", "focusin"]) node.addEventListener(e, () => clearTimeout(timer)); announce(`${title} ${text}`);
}
