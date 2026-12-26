import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const css = await readFile(new URL("../design-preview/public/assets/css/themes.css", import.meta.url), "utf8");
const themes = Object.fromEntries([...css.matchAll(/\[data-theme="(\w+)"\]\s*\{([^}]+)\}/g)].map(([, id, body]) => [id, Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]))]));
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const TEXT = [["ink", "ground"], ["ink", "panel"], ["ink", "panel-2"], ["ink-2", "ground"], ["ink-2", "panel"], ["ink-2", "panel-2"], ["accent", "ground"], ["accent", "panel"], ["accent", "panel-2"], ["danger", "panel"], ["danger", "panel-2"], ["good", "panel"], ["on-fill", "fill"], ["on-fill", "fill-2"], ["panel", "ink"], ["sky-ink", "ground"]];
const GRAPHIC = [["edge", "panel"], ["edge", "ground"], ["star", "panel"], ["star", "ground"], ["focus", "panel"], ["focus", "ground"], ["focus", "panel-2"], ["accent", "panel"]];

test("all six skies are defined", () => assert.deepEqual(Object.keys(themes), ["elysian", "midnight", "rosewater", "grove", "pearl", "crimson"]));
for (const [id, t] of Object.entries(themes)) {
  test(`${id}: text meets WCAG AA (4.5:1)`, () => { for (const [a, b] of TEXT) assert.ok(ratio(t[a], t[b]) >= 4.5, `${a} on ${b}: ${ratio(t[a], t[b]).toFixed(2)}`); });
  test(`${id}: controls and focus meet 3:1`, () => { for (const [a, b] of GRAPHIC) assert.ok(ratio(t[a], t[b]) >= 3, `${a} on ${b}: ${ratio(t[a], t[b]).toFixed(2)}`); });
}
