// Opens My Universe with what is saved to the account, then keeps the two in step.
// The app itself is unchanged: this seeds it, starts it, and listens to it.
import { createSaving } from "/members/saving.js";
import { join } from "/members/records.js";
import { openState } from "/assets/js/demo.js";
import { showSaving } from "/assets/js/place.js";
import { connectInfinity } from "/assets/js/infinity-panel.js";
import { button, h, icon, notice } from "/assets/js/dom.js";

const root = document.documentElement, scope = root.dataset.vault, owner = scope === "owner";
const DAY = "liora.preview.day", LOOK = "liora.preview.look", MEMORY = "liora.saved";
const QUIET_MS = 800, LOOK_MS = 20000, TYPING_MS = 4000, REST_MS = 600000;
/** A membership that has closed is asked for again, so the server chooses where its owner goes. */
const door = (status) => (!owner && status === 403 ? location.reload() : location.replace(`${owner ? "/owner/" : "/members/"}${location.hash}`));

async function call(path, options = {}) {
  try {
    const response = await fetch(`/api/vault/${scope}${path}`, { cache: "no-store", ...options });
    const json = response.headers.get("content-type")?.startsWith("application/json") ? await response.json() : {};
    return { ...json, ok: response.ok, status: response.status };
  } catch {
    return { ok: false, status: 0 };
  }
}
const pull = (since) => call(`?since=${since}`);
const push = (changes, keepalive = false) => call("", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changes }), keepalive });

function connectTools(workspace) {
  const path = `/infinity/${scope}`;
  async function toolCall(resource, options = {}) {
    try {
      const response = await fetch(`${path}/${resource}`, { ...options, cache: "no-store", signal: AbortSignal.timeout(5000) });
      const json = response.headers.get("content-type")?.startsWith("application/json") ? await response.json() : {};
      return { ...json, ok: response.ok, status: response.status };
    } catch {
      return { ok: false, status: 0 };
    }
  }
  const binding = { "X-Liora-Workspace": workspace ?? "" };
  connectInfinity({
    async allowed() {
      const access = await toolCall("access");
      return access.ok && access.workspace === workspace;
    },
    load: resource => import(`${path}/${resource}.js`),
    layouts: change => toolCall("layouts", change ? {
      method: "POST", headers: { ...binding, "Content-Type": "application/json" }, body: JSON.stringify(change)
    } : { headers: binding })
  });
}

const recall = (area, key) => { try { return JSON.parse(window[area].getItem(key)); } catch { return null; } };
const keep = (area, key, value) => { try { window[area].setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

/** Everything saved so far, however many answers it takes. Stops with the first that fails. */
async function pullAll() {
  const records = []; let since = 0, name = null;
  for (let more = true; more;) { const got = await pull(since); if (!got.ok) return got; records.push(...got.records); since = got.version; ({ more, name } = got); }
  return { ok: true, records, version: since, name };
}

async function startApp() {
  await import("/assets/js/app.js");
  await import(owner ? "/owner/universe.js" : "/members/controls.js");
  if (owner) {
    const customers = (cls) => h("a", { class: cls, href: "/administration/", title: "Customers" }, icon("habits"), h("span", {}, "Customers"));
    document.querySelector(".rail-foot").append(customers("btn plain owner-out")); document.querySelector("#foot p:last-child").append(h("a", { href: "/administration/" }, "Customers"));
  }
}

async function open() {
  const saved = await pullAll();
  if (!saved.ok) {
    if (saved.status === 401 || saved.status === 403) return door(saved.status);
    // Storage is not connected. The owner keeps My Universe exactly as it was, in this tab only.
    if (saved.status === 503 && saved.error && owner) {
      connectTools(null);
      return startApp();
    }
    return unreachable();
  }
  let memory = recall("sessionStorage", MEMORY); const day = recall("sessionStorage", DAY);
  // Only the same person's tab may add to this account. The owner's tab from before saving existed counts.
  if (memory?.name !== saved.name) memory = null;
  const first = saved.version === 0, mine = day && (memory || (owner && first && recall("sessionStorage", MEMORY) === null));
  if (!mine) {
    const had = first ? { state: openState(), prefs: null } : join(new Map(saved.records.map((r) => [r.key, r.value])));
    if (!keep("sessionStorage", DAY, had.state)) return blocked();
    if (had.prefs) keep("localStorage", LOOK, had.prefs);
    memory = null;
  }
  root.dataset.kept = "account";
  connectTools(saved.name);
  if (first && !mine && !location.hash) history.replaceState(null, "", "#/welcome");
  await run(saved, memory);
}

async function run(saved, memory) {
  const store = await import("/assets/js/store.js"), timer = await import("/assets/js/focus-timer.js");
  const { completeState } = await import("/assets/js/model.js");
  let typed = 0, unsaved = false, wait = null, touched = Date.now(), told = false, looks = 0;
  const writing = () => document.activeElement?.matches?.("textarea, input:not([type=checkbox], [type=radio], [type=range])");

  const saving = createSaving({
    pull, push, memory, busy: () => writing() && Date.now() - typed < TYPING_MS,
    read: () => ({ state: store.state, prefs: store.prefs }),
    adopt({ state, prefs }) {
      const field = document.activeElement, at = field?.tagName === "TEXTAREA" ? [field.dataset.fk, field.selectionStart] : null;
      if (prefs) store.setPrefs(prefs, { quiet: true });
      store.update((now) => { for (const key of Object.keys(now)) delete now[key]; Object.assign(now, completeState(state)); });
      const again = document.activeElement; if (at && again?.dataset.fk === at[0]) again.setSelectionRange(at[1], at[1]);
      timer.run();
    }
  });
  /** `name` ties this tab's copy to one account. Without room for it, the server's copy is used next time. */
  const remember = () => { if (!keep("sessionStorage", MEMORY, { name: saved.name, ...saving.memory() })) try { sessionStorage.removeItem(MEMORY); } catch { /* nothing kept */ } };

  async function sync(options) {
    const result = await saving.sync(options); remember();
    if (result === 401 || result === 403) return door(result);
    const fine = result === "saved"; unsaved = !fine;
    if (fine) { showSaving("Saved"); told = false; } else if (result === "waiting") { showSaving("Saving"); later(TYPING_MS); }
    else {
      showSaving("Not saved yet"); later(LOOK_MS);
      if (!told) { told = true; notice(result === "long" ? "One page is too long to save. Move part of it to another page." : result === 409 ? "Your account is full, so the newest changes are not saved." : "Liora cannot be reached. Your changes are safe while this tab stays open.", { kind: "trouble" }); }
    }
  }
  function later(ms, options) { clearTimeout(wait); wait = setTimeout(() => sync(options), ms); }

  saving.absorb(saved.records, saved.version); remember();
  store.onSave(() => { if (!saving.pending().length) return; unsaved = true; showSaving("Saving"); later(QUIET_MS, { fetchFirst: false }); });
  await startApp();
  for (const type of ["input", "pointerdown", "keydown"]) addEventListener(type, () => { touched = Date.now(); if (type === "input") typed = touched; }, true);
  setInterval(() => { if (!document.hidden && !unsaved && (Date.now() - touched < REST_MS || ++looks % 6 === 0)) sync(); }, LOOK_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
  addEventListener("online", () => sync());
  // Leaving: send what is left without waiting. Browsers allow 64 KB for this.
  addEventListener("pagehide", () => { const left = saving.pending(); if (left.length && JSON.stringify(left).length < 60000) push(left, true); });
  addEventListener("beforeunload", (event) => { if (unsaved && !navigator.onLine) event.preventDefault(); });
  await sync();
}

function message(title, text, ...actions) {
  document.querySelector("#main").replaceChildren(h("div", { class: "view" }, h("div", { class: "panel" }, h("div", { class: "empty" }, h("h1", { tabindex: "-1", class: "display" }, title), h("p", {}, text), h("div", { class: "row" }, actions)))));
  document.querySelector("#main h1").focus();
}
const unreachable = () => message("A cloud passed over.", "Liora could not reach what you have saved. Nothing is lost.", button("Try again", "gold", () => location.reload()));
const blocked = () => message("This browser is keeping Liora out.", "It does not allow this site to hold anything, even for one visit. Allow site data for Liora, or use another browser.");

await open();
