import { announce, button, field, h } from "../../assets/js/dom.js";
import { defaultWidgets, repairWidgets } from "../../assets/js/model.js";

const messages = {
  stale_layouts: "The saved layouts changed on another device. The list is up to date. Try again.",
  duplicate_name: "A saved layout already uses that name.",
  preset_limit: "You can save up to eight layouts. Delete one to make room.",
  invalid_preset: "The layout could not be saved. Check the name and try again."
};

export async function mount(slot, board, { layouts, allowed }) {
  const name = h("input", { type: "text", class: "input", maxlength: 48, required: true, autocomplete: "off" });
  const status = h("p", { class: "quiet small", role: "status" });
  const list = h("ul", { class: "preset-list" });
  const save = h("button", { type: "submit", class: "btn gold", disabled: true }, "Save current layout");
  const reset = button("Reset to default", "line", () => restore(), { disabled: true });
  const retry = button("Try again", "line", () => run(), { hidden: true });
  const controls = h("form", { class: "preset-form", on: { submit: event => {
    event.preventDefault();
    if (current) run({ action: "save", version: current.version, name: name.value, widgets: board.widgets() });
  } } }, field("Preset name", name), h("div", { class: "row" }, save, reset));
  const panel = h("section", { class: "panel infinity-section", "aria-labelledby": "layout-presets" },
    h("h2", { class: "display", id: "layout-presets" }, "Layout presets"),
    h("p", { class: "quiet" }, "Save the order, size, and visibility of your widgets. Resetting keeps your saved presets."),
    controls, list, status, retry);
  let current = null, busy = false, closed = false;

  function draw(presets) {
    list.replaceChildren(...presets.map(preset => h("li", {}, h("strong", {}, preset.name), h("div", { class: "row" },
      button("Restore", "line", () => restore(preset.id), { "aria-label": `Restore ${preset.name}` }),
      button("Delete", "plain", () => run({ action: "delete", version: current.version, id: preset.id }),
        { "aria-label": `Delete ${preset.name}` })))));
  }

  function close() {
    closed = true;
    current = null;
    if (slot.isConnected) slot.replaceChildren(h("p", { class: "quiet", role: "status" }, "Layout presets are unavailable. Reopen the board to check access."));
  }

  async function run(change, apply) {
    if (busy || closed || !slot.isConnected) return;
    busy = true;
    panel.setAttribute("aria-busy", "true");
    const result = await layouts(change);
    busy = false;
    if (closed || !slot.isConnected) return;
    if (result.status === 401 || result.status === 403) return close();
    panel.removeAttribute("aria-busy");
    if (Array.isArray(result.presets)) {
      current = result;
      draw(result.presets);
    }
    save.disabled = reset.disabled = !current;
    retry.hidden = Boolean(current);
    if (!result.ok) {
      status.textContent = messages[result.error] ?? "Liora couldn’t reach your saved layouts. Try again.";
      return;
    }
    if (change?.action === "save") {
      name.value = "";
      name.focus();
    }
    if (change?.action === "delete") name.focus();
    status.textContent = change?.action === "save" ? "Layout saved." : change?.action === "delete" ? "Preset deleted." :
      result.presets.length ? "" : "No saved layouts yet.";
    apply?.(current.presets);
  }

  function restore(id) {
    return run(undefined, presets => {
      const preset = presets.find(entry => entry.id === id);
      if (id && !preset) {
        status.textContent = "This preset was deleted on another device.";
        name.focus();
        return;
      }
      board.apply(preset ? repairWidgets(preset.widgets) : defaultWidgets());
      announce(preset ? "Saved layout restored." : "The default layout is restored.");
    });
  }

  async function recheck() {
    if (closed || !slot.isConnected) return;
    if (!await allowed()) return close();
    if (slot.isConnected) setTimeout(recheck, 30000);
  }

  status.textContent = "Opening your saved layouts…";
  slot.replaceChildren(panel);
  await run();
  if (!closed && slot.isConnected) setTimeout(recheck, 30000);
}
