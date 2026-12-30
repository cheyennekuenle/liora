import { h } from "./dom.js";

let tools;

// Only the account bootstrap provides the access check and module loader.
export function connectInfinity(accountTools) {
  tools = accountTools;
}

export function infinityPanel(resource, data) {
  if (!tools) return null;
  const slot = h("div", { class: "infinity-slot" });
  const connection = tools;
  const { allowed, load } = connection;
  requestAnimationFrame(async () => {
    if (!slot.isConnected || !await allowed() || !slot.isConnected) return;
    try {
      const { mount } = await load(resource);
      if (slot.isConnected && await allowed() && slot.isConnected) await mount(slot, data, connection);
    } catch {
      // An unavailable extension leaves the existing workspace usable.
    }
  });
  return slot;
}
