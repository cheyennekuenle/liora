// Small DOM toolkit. Text is always set as text, never parsed as HTML.
const SVG = "http://www.w3.org/2000/svg";
function build(node, props, kids) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "on") for (const [type, fn] of Object.entries(v)) node.addEventListener(type, fn);
    else if (k === "style") for (const [name, value] of Object.entries(v)) node.style.setProperty(name, value);
    else if (k === "data") for (const [name, value] of Object.entries(v)) { if (value !== undefined && value !== null) node.dataset[name] = value; }
    else if (k === "value" || k === "checked" || k === "disabled" || k === "indeterminate") node[k] = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
  return node;
}
export const h = (tag, props, ...kids) => build(document.createElement(tag), props, kids);
export const s = (tag, props, ...kids) => build(document.createElementNS(SVG, tag), props, kids);
export const $ = (sel, root = document) => root.querySelector(sel);

const PATHS = {
  universe: "M12 5.800a6.200 6.200 0 1 0 0 12.400 6.200 6.200 0 0 0 0-12.400zM4.600 16.400c-1.500 2-1.900 3.500-1.200 4.200 1.500 1.500 7.200-1.800 12-6.600S23 3.500 21.500 2.800c-.7-.6-2.200-.2-4.100 1", planner: "M4.500 5.500h15M4.500 5.500v14M9 9.500h7.500M9 13.500h10.500M9 17.500h5", habits: "M12 3.500c3 3.200 4.500 5.700 4.500 8a4.500 4.500 0 0 1-9 0c0-2.300 1.500-4.800 4.500-8zM12 16v4.500M8.500 20.500h7", notes: "M5.500 4.500h13v10l-5 5h-8zM18.500 14.500h-5v5M9 9h6M9 12.500h3.500",
  analytics: "M4.500 19.500h15M7 16v-4M12 16V6M17 16v-7", settings: "M4.500 8h8M17 8h2.500M4.500 16H7M11.500 16h8M14.700 5.800a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400zM9.300 13.800a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400z", sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400", rail: "M4.500 5.500h15v13h-15zM9.500 5.500v13", idea: "M12 3.500l1.900 6.600 6.600 1.900-6.600 1.900L12 20.500l-1.900-6.600L3.500 12l6.600-1.900z", pin: "M8.500 4.500h7M10 4.500v6l-2.500 3.500h9L14 10.500v-6M12 14v6",
  stopwatch: "M12 7a6.800 6.800 0 1 0 0 13.600 6.800 6.800 0 0 0 0-13.600zM12 7V3.500M9.500 3.500h5M12 13.800V10M17.500 7.500l1.300-1.300", again: "M6 5v4.500h4.500M6.300 9.300a7 7 0 1 1-1.100 4.700",
  plus: "M12 5v14M5 12h14", close: "M6 6l12 12M18 6L6 18", left: "M14.5 5.5L8 12l6.5 6.5", right: "M9.5 5.5L16 12l-6.5 6.5", up: "M5.5 14.5L12 8l6.5 6.5", down: "M5.5 9.5L12 16l6.5-6.5",
  today: "M3 17h18M6.5 17a5.5 5.5 0 0 1 11 0M12 4.5v3M4.6 8.6l1.9 1.9M19.4 8.6l-1.9 1.9", calendar: "M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4v4M15.5 4v4", tasks: "M9.5 6.5H20M9.5 12H20M9.5 17.5H20M5 6.5h.01M5 12h.01M5 17.5h.01",
  journal: "M6 4.5h10.5a2 2 0 0 1 2 2v13H8a2 2 0 0 1-2-2zM6 17.5a2 2 0 0 1 2-2h10.5M9.5 8.5h5.5", focus: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM15.5 7.2a7 7 0 0 0 0 9.6", goals: "M5 18l4-8 5 4 5-9M5 18h.01M9 10h.01M14 14h.01M19 5h.01",
  countdowns: "M6 20v-9a6 6 0 0 1 12 0v9zM12 9v4l2.4 1.6", share: "M12 15V4M8 7.5L12 4l4 3.5M6 12v7.5h12V12", more: "M6 12h.01M12 12h.01M18 12h.01", appearance: "M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z",
  pencil: "M5 19l1-4L16 5l3 3L9 18zM14 7l3 3", trash: "M5 7h14M9.5 7V4.8h5V7M7 7l.8 12.5h8.4L17 7", arrange: "M4.5 5h9v6h-9zM16.5 5h3v6h-3zM4.5 14h3v5h-3zM10.5 14h9v5h-9z", play: "M8.5 5.5v13l10-6.5z", pause: "M8.5 6v12M15.5 6v12", stop: "M7 7h10v10H7z",
  alert: "M12 4.5l8.5 15h-17zM12 10v4.5M12 17h.01", check: "M5.5 12.5l4.5 4.5 8.5-10", search: "M10.8 4.8a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15.2 15.2L20 20", north: "M12 3.5v17M7.5 8L12 3.5 16.5 8", wider: "M4 12h16M7.5 8.5L4 12l3.5 3.5M16.5 8.5L20 12l-3.5 3.5", eyeoff: "M4 5l16 14M6.5 8.4A13 13 0 0 0 3.5 12c2 3.4 5 5.2 8.5 5.2 1.4 0 2.7-.3 3.9-.8M10 6.9c.6-.1 1.300-.1 2-.1 3.500 0 6.500 1.800 8.500 5.200-.5.9-1.100 1.700-1.800 2.400", place: "M12 20.500s6-5.600 6-10.300a6 6 0 0 0-12 0c0 4.700 6 10.300 6 10.300zM12 12.200a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", download: "M12 4v11M7.500 11L12 15.500 16.500 11M5 19.500h14"
};
export const icon = (name) => s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": name === "more" || name === "tasks" || name === "goals" ? 1.7 : 1.5, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, s("path", { d: PATHS[name] }));
export const mark = () => s("svg", { viewBox: "0 0 32 32", fill: "none", "aria-hidden": "true" },
  s("circle", { cx: 16, cy: 16, r: 10.5, stroke: "var(--gold)", "stroke-width": 1.2 }), s("path", { d: "M4 28L28 4", stroke: "var(--gold)", "stroke-width": .8 }),
  s("circle", { cx: 16, cy: 16, r: 4.6, fill: "currentColor" }), s("circle", { cx: 23.4, cy: 8.600, r: 2.500, fill: "currentColor" }), s("circle", { cx: 8.600, cy: 23.400, r: 1.600, fill: "currentColor" }));

export const button = (label, kind, onclick, { icon: i, ...rest } = {}) => h("button", { type: "button", class: `btn ${kind}`, on: { click: onclick }, ...rest }, i && icon(i), label);
export const iconButton = (label, i, onclick, rest = {}) => h("button", { type: "button", class: "btn icon", "aria-label": label, title: label, on: { click: onclick }, ...rest }, icon(i));
let n = 0; export const uid = (p = "f") => `${p}-${++n}`;
export function field(label, control, { hint, error } = {}) {
  const id = control.id || (control.id = uid()), notes = [];
  if (hint) notes.push(h("p", { class: "hint", id: id + "-hint" }, hint));
  if (error) notes.push(h("p", { class: "error", id: id + "-error" }, icon("alert"), error));
  if (notes.length) control.setAttribute("aria-describedby", notes.map((x) => x.id).join(" "));
  if (error) control.setAttribute("aria-invalid", "true");
  return h("div", { class: "field" }, h("label", { for: id }, label), control, notes);
}
export function choices(legend, name, options, value, onchange, { hidden = false, ...rest } = {}) {
  return h("fieldset", { class: "field", ...rest }, h("legend", { class: hidden ? "sr" : "" }, legend), h("div", { class: "choices" }, options.map((o) =>
    h("label", { class: "choice" }, h("input", { type: "radio", name, value: o.id, checked: o.id === value, on: { change: () => onchange?.(o.id) }, data: { fk: `${name}-${o.id}` } }), h("span", {}, o.icon, o.label)))));
}

const polite = () => $("#live");
export function announce(text) { const el = polite(); if (!el) return; el.textContent = ""; setTimeout(() => { el.textContent = text; }, 60); }
export const noticeNode = (text, { kind = "calm", action, onclose } = {}) => h("div", { class: `notice ${kind}` }, icon(kind === "trouble" ? "alert" : "check"), h("p", {}, text),
  action && button(action.label, "plain", () => { action.run(); onclose?.(); }), iconButton("Dismiss notice", "close", () => onclose?.()));
/** A notice stays while it is hovered or holds focus, and long enough to reach its action. */
export function notice(text, options = {}) {
  const host = $("#notices"); if (!host) return;
  while (host.children.length > 1) host.firstChild.remove();
  let timer; const close = () => { clearTimeout(timer); const back = node.contains(document.activeElement); node.remove(); if (back) $("h1")?.focus({ preventScroll: true }); };
  const node = noticeNode(text, { ...options, onclose: close });
  const wait = () => { clearTimeout(timer); timer = setTimeout(close, options.action ? 12000 : 7000); };
  for (const e of ["mouseenter", "focusin"]) node.addEventListener(e, () => clearTimeout(timer));
  for (const e of ["mouseleave", "focusout"]) node.addEventListener(e, wait);
  host.append(node); wait(); announce(text);
}
/** Native modal dialog: focus trap, Escape and focus return come from the browser. */
export function openDialog(title, fill, { wide = false } = {}) {
  const id = uid("d"), back = document.activeElement, fk = back?.dataset?.fk;
  const dialog = h("dialog", { "aria-labelledby": id, class: wide ? "wide" : "" });
  const close = () => dialog.close();
  dialog.addEventListener("close", () => { dialog.remove(); if (document.contains(back) && back !== document.body) back.focus({ preventScroll: true }); else (fk && $(`[data-fk="${CSS.escape(fk)}"]`) || $("h1"))?.focus({ preventScroll: true }); });
  dialog.addEventListener("pointerdown", (e) => { if (e.target === dialog) { const r = dialog.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(); } });
  dialog.append(h("div", { class: "sheet" }, h("header", {}, h("h2", { id, class: "display", style: { "font-size": "var(--step-3)" } }, title), iconButton("Close", "close", close)), fill(close)));
  document.body.append(dialog); dialog.showModal(); $("[autofocus]", dialog)?.focus();
  return dialog;
}
export function empty({ scene, title, text, action, level = "h2", compact = false }) {
  return h("div", { class: `empty ${compact ? "compact" : ""}` }, scene, h(level, { class: "display", style: { "font-size": compact ? "var(--step-1)" : "var(--step-3)" } }, title), h("p", {}, text), action);
}
export const still = () => document.documentElement.dataset.motion === "still";
